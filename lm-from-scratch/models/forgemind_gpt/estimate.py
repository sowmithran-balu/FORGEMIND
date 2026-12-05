"""Parameter, VRAM, and compute-optimal training estimator using PyTorch meta-device instantiation."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from typing import Any

import torch

from .config import PRESETS, GPTConfig, get_preset
from .model import ForgemindGPT


@dataclass
class MemoryEstimate:
    preset: str
    params: int
    weights_gb: float
    grads_gb: float
    optimizer_gb: float
    activations_gb: float
    total_gb: float
    gpu_total_gb: float
    gpu_free_gb: float
    fits_total: bool
    fits_free: bool
    margin_total_gb: float
    compute_optimal_tokens: int


def count_parameters_meta(cfg: GPTConfig) -> int:
    """Exact parameter count on PyTorch meta device (zero GPU/CPU memory allocated)."""
    with torch.device("meta"):
        model = ForgemindGPT(cfg)
        return model.num_parameters(non_embedding=False)


def estimate_activation_bytes(cfg: GPTConfig, micro_batch: int, dtype_bytes: int) -> int:
    """Approximate per-token Transformer activation footprint (attention + FFN + residual)."""
    seq = cfg.block_size
    if cfg.grad_checkpointing:
        # Store block boundary residuals + 1 active block's intermediates
        per_layer_boundary = micro_batch * seq * cfg.n_embd * dtype_bytes * cfg.n_layer
        active_block = micro_batch * seq * (cfg.n_embd * 6 + cfg.ffn_dim * 2) * dtype_bytes
        active_attn = micro_batch * cfg.n_head * seq * seq * dtype_bytes
        return int(per_layer_boundary + active_block + active_attn)
    # Without checkpointing: retain QKV, attention probabilities, FFN intermediates across all layers
    per_block = (
        micro_batch * seq * (cfg.n_embd * 8 + cfg.ffn_dim * 3) * dtype_bytes
        + micro_batch * cfg.n_head * seq * seq * dtype_bytes
    )
    return int(cfg.n_layer * per_block + micro_batch * seq * cfg.vocab_size * dtype_bytes)


def estimate_training_memory(
    preset_name: str,
    *,
    micro_batch: int = 2,
    mixed_precision: bool = True,
    grad_checkpointing: bool = False,
) -> MemoryEstimate:
    cfg = get_preset(preset_name, grad_checkpointing=grad_checkpointing)
    params = count_parameters_meta(cfg)

    weight_bytes = 2 if mixed_precision else 4
    grad_bytes = 2 if mixed_precision else 4
    # AdamW with mixed precision: fp32 master weights (4B) + m (4B) + v (4B) = 12B/param; pure fp32: m+v = 8B/param
    opt_bytes = 12 if mixed_precision else 8
    act_dtype_bytes = 2 if mixed_precision else 4

    w_b = params * weight_bytes
    g_b = params * grad_bytes
    o_b = params * opt_bytes
    a_b = estimate_activation_bytes(cfg, micro_batch, act_dtype_bytes)
    tot_b = w_b + g_b + o_b + a_b

    gb = 1024 ** 3
    if torch.cuda.is_available():
        free_b, total_b = torch.cuda.mem_get_info(0)
        gpu_free_gb = free_b / gb
        gpu_total_gb = total_b / gb
    else:
        gpu_free_gb = 0.0
        gpu_total_gb = 0.0

    total_gb = tot_b / gb
    return MemoryEstimate(
        preset=preset_name,
        params=params,
        weights_gb=w_b / gb,
        grads_gb=g_b / gb,
        optimizer_gb=o_b / gb,
        activations_gb=a_b / gb,
        total_gb=total_gb,
        gpu_total_gb=gpu_total_gb,
        gpu_free_gb=gpu_free_gb,
        fits_total=total_gb <= gpu_total_gb if gpu_total_gb > 0 else False,
        fits_free=total_gb <= gpu_free_gb if gpu_free_gb > 0 else False,
        margin_total_gb=gpu_total_gb - total_gb,
        compute_optimal_tokens=params * 20,
    )


def format_report(micro_batch: int = 2, measured_tok_per_sec: float | None = None) -> str:
    lines: list[str] = []
    if torch.cuda.is_available():
        free_b, total_b = torch.cuda.mem_get_info(0)
        lines.append(
            f"GPU: {torch.cuda.get_device_name(0)} | Total VRAM: {total_b / (1024**3):.2f} GB | Free VRAM: {free_b / (1024**3):.2f} GB"
        )
    else:
        lines.append("GPU: CUDA unavailable (CPU-only host)")

    header = (
        f"{'Preset':<15} | {'Params':>9} | {'Mode':<14} | {'Ckpt':<4} | {'W+G+Opt':>8} | "
        f"{'Act':>7} | {'Total':>8} | {'Status (Margin)':<22} | {'Chinchilla Tok':>14}"
    )
    lines.append("")
    lines.append(header)
    lines.append("-" * len(header))

    for name in PRESETS:
        for mixed, ckpt in ((False, False), (True, False), (True, True)):
            est = estimate_training_memory(
                name,
                micro_batch=micro_batch,
                mixed_precision=mixed,
                grad_checkpointing=ckpt,
            )
            mode_str = "fp16/bf16 AMP" if mixed else "fp32"
            ckpt_str = "yes" if ckpt else "no"
            static_gb = est.weights_gb + est.grads_gb + est.optimizer_gb
            status = (
                f"FITS ({est.margin_total_gb:+.2f} GB)"
                if est.fits_total
                else f"DOES NOT FIT ({est.margin_total_gb:+.2f} GB)"
            )
            tok_b = f"{est.compute_optimal_tokens / 1e9:.2f}B"
            lines.append(
                f"{name:<15} | {est.params / 1e6:>7.2f}M | {mode_str:<14} | {ckpt_str:<4} | "
                f"{static_gb:>6.2f}GB | {est.activations_gb:>5.2f}GB | {est.total_gb:>6.2f}GB | "
                f"{status:<22} | {tok_b:>14}"
            )
            if measured_tok_per_sec and measured_tok_per_sec > 0:
                hours = est.compute_optimal_tokens / measured_tok_per_sec / 3600.0
                lines.append(
                    f"    -> At {measured_tok_per_sec:,.0f} tok/s loader rate: ~{hours:,.1f} hrs (data transfer bound only)"
                )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Estimate ForgemindGPT parameter count & GPU VRAM fit.")
    parser.add_argument("--preset", choices=list(PRESETS.keys()), default="forgemind-1b")
    parser.add_argument("--micro-batch", type=int, default=2)
    parser.add_argument("--tokens-per-sec", type=float, default=None)
    args = parser.parse_args()

    print(f"=== Single Preset Detail ({args.preset}, micro_batch={args.micro_batch}) ===")
    for mixed, ckpt in ((False, False), (True, False), (True, True)):
        est = estimate_training_memory(
            args.preset,
            micro_batch=args.micro_batch,
            mixed_precision=mixed,
            grad_checkpointing=ckpt,
        )
        verdict = "FITS" if est.fits_total else "DOES NOT FIT"
        print(
            f"  {'AMP' if mixed else 'FP32'} (ckpt={'on' if ckpt else 'off'}): "
            f"weights={est.weights_gb:.2f}GB, grads={est.grads_gb:.2f}GB, opt={est.optimizer_gb:.2f}GB, "
            f"act={est.activations_gb:.2f}GB -> total={est.total_gb:.2f}GB vs GPU {est.gpu_total_gb:.2f}GB "
            f"=> {verdict} (margin {est.margin_total_gb:+.2f} GB)"
        )

    print("\n=== All Presets Comparison Table ===")
    print(format_report(micro_batch=args.micro_batch, measured_tok_per_sec=args.tokens_per_sec))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
