"""Inspect prepared token datasets, show BPE samples, check GPU transfer throughput, and plot stats."""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("MPLCONFIGDIR", str(Path(__file__).resolve().parents[1] / "outputs" / ".mplconfig"))
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
from tqdm import tqdm

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from scripts.dataset import get_dataloaders
from scripts.prepare_data import DataConfig, load_tokenizer, load_yaml_config


def benchmark_loader(cfg: DataConfig, num_workers: int, num_batches: int = 200) -> float:
    bench_cfg = DataConfig(**{**cfg.__dict__, "num_workers": num_workers})
    train_loader, _ = get_dataloaders(bench_cfg, PROJECT_ROOT)
    device = torch.device("cuda:0" if torch.cuda.is_available() else "cpu")

    tokens_seen = 0
    it = iter(train_loader)
    t0 = time.perf_counter()
    for _ in tqdm(range(num_batches), desc=f"Throughput (workers={num_workers})", ncols=80):
        try:
            x, y = next(it)
        except StopIteration:
            it = iter(train_loader)
            x, y = next(it)
        _ = x.to(device, non_blocking=True)
        _ = y.to(device, non_blocking=True)
        tokens_seen += int(x.numel())
    if torch.cuda.is_available():
        torch.cuda.synchronize()
    elapsed = max(1e-6, time.perf_counter() - t0)
    return tokens_seen / elapsed


def main() -> int:
    parser = argparse.ArgumentParser(description="Inspect and benchmark tokenized GPT-2 dataset pipeline.")
    parser.add_argument("--block-size", type=int, default=None)
    parser.add_argument("--batch-size", type=int, default=None)
    parser.add_argument("--num-workers", type=int, default=None)
    parser.add_argument("--batches", type=int, default=200)
    args = parser.parse_args()

    cfg = load_yaml_config(PROJECT_ROOT / "configs" / "data.yaml")
    if args.block_size is not None:
        cfg.block_size = args.block_size
    if args.batch_size is not None:
        cfg.batch_size = args.batch_size
    if args.num_workers is not None:
        cfg.num_workers = args.num_workers

    processed = PROJECT_ROOT / cfg.processed_dir
    meta = json.loads((processed / "meta.json").read_text(encoding="utf-8"))
    tokenizer = load_tokenizer(cfg, PROJECT_ROOT)

    print("=== 1. Dataset Statistics ===")
    print(f"Source               : {meta['source']}")
    print(f"Total tokens         : {meta['total_tokens']:,}")
    print(f"Train tokens         : {meta['train_tokens']:,}")
    print(f"Val tokens           : {meta['val_tokens']:,}")
    print(f"Actual split ratio   : {meta['actual_split_ratio']:.4f} / {1 - meta['actual_split_ratio']:.4f}")
    print(f"Vocab size           : {meta['vocab_size']}")
    print(f"Documents            : {meta['num_documents']:,}")

    print("\n=== 2. BPE Tokenization Samples (IDs & Convert IDs to Tokens) ===")
    bpe_samples = [
        " = Valkyria Chronicles III = ",
        "Supercalifragilisticexpialidocious transformations in deep learning!",
        "Cost: $42.50 — updated on 2026-12-01 (UTC); verify_env.py passed.",
    ]
    for idx, sample in enumerate(bpe_samples, start=1):
        ids = tokenizer.encode(sample, add_special_tokens=False)
        toks = tokenizer.convert_ids_to_tokens(ids)
        pairs = [f"{tid}:{t}" for tid, t in zip(ids, toks)]
        print(f"Sample {idx}: {sample!r}")
        print(f"  Tokens : {' | '.join(pairs)}")

    print("\n=== 3. Decode Round-Trip Check (5 Samples) ===")
    roundtrip_texts = [
        "GPT-2 byte-level BPE preserves whitespace, tabs\tand newlines\nlosslessly.",
        " = Heading with Symbols & Punctuation (1999–2026)! = ",
        "def attention(q, k, v): return torch.softmax(q @ k.T, dim=-1) @ v",
        "Rare compound words: electroencephalographically, counterrevolutionary.",
        "Mixed unicode & ASCII: café, naïve, 3.14159 >= 2.71828!",
    ]
    all_rt_pass = True
    for idx, txt in enumerate(roundtrip_texts, start=1):
        ok = tokenizer.decode(tokenizer.encode(txt, add_special_tokens=False)) == txt
        all_rt_pass = all_rt_pass and ok
        print(f"  Round-trip {idx}: {'PASS' if ok else 'FAIL'}")
    print(f"Round-trip overall   : {'PASS' if all_rt_pass else 'FAIL'}")

    print("\n=== 4. GPU Batch Inspection & Next-Token Shift Check ===")
    train_loader, _ = get_dataloaders(cfg, PROJECT_ROOT)
    device = torch.device("cuda:0" if torch.cuda.is_available() else "cpu")
    x_cpu, y_cpu = next(iter(train_loader))
    x = x_cpu.to(device, non_blocking=True)
    y = y_cpu.to(device, non_blocking=True)
    if torch.cuda.is_available():
        torch.cuda.synchronize()
    shift_ok = bool(torch.equal(y[:, :-1], x[:, 1:]))
    print(f"x.shape              : {tuple(x.shape)} | dtype={x.dtype} | device={x.device}")
    print(f"y.shape              : {tuple(y.shape)} | dtype={y.dtype} | device={y.device}")
    print(f"y[:, :-1] == x[:, 1:]: {shift_ok}")

    print("\n=== 5. First Batch Sequence Decoded (x[0] & y[0]) ===")
    print(f"x[0]: {tokenizer.decode(x_cpu[0].tolist())!r}")
    print(f"y[0]: {tokenizer.decode(y_cpu[0].tolist())!r}")

    print("\n=== 6. Token Frequency Summary (train.bin) ===")
    train_mm = np.memmap(processed / "train.bin", dtype=np.uint16, mode="r")
    counts = np.bincount(train_mm, minlength=meta["vocab_size"])
    top_ids = np.argsort(-counts)[:15]
    for rank, tid in enumerate(top_ids, start=1):
        decoded = tokenizer.decode([int(tid)])
        print(f"  {rank:2d}. id={int(tid):5d} ({counts[tid]:7,}) -> {decoded!r}")
    eos_id = int(meta["eos_token_id"])
    eos_pct = (int(counts[eos_id]) / max(1, len(train_mm))) * 100.0
    print(f"EOS token (id={eos_id}) share: {int(counts[eos_id]):,} ({eos_pct:.3f}%)")

    print("\n=== 7. Saving Token Stats Histogram ===")
    doc_lengths = np.load(processed / "doc_lengths.npy")
    plot_path = PROJECT_ROOT / cfg.outputs_dir / "token_stats.png"
    plot_path.parent.mkdir(parents=True, exist_ok=True)
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.2))
    axes[0].hist(doc_lengths, bins=40, color="#2563EB", edgecolor="#181818", alpha=0.88)
    axes[0].set_title("Document Length Distribution (tokens)")
    axes[0].set_xlabel("Tokens per Document")
    axes[0].set_ylabel("Document Count")
    axes[0].grid(True, alpha=0.25)

    # Sequence window non-EOS density across training windows
    sample_windows = [
        int((np.asarray(train_mm[i * cfg.block_size : (i + 1) * cfg.block_size]) != eos_id).sum())
        for i in range(min(400, len(train_mm) // cfg.block_size))
    ]
    axes[1].hist(sample_windows, bins=20, color="#10B981", edgecolor="#181818", alpha=0.88)
    axes[1].set_title(f"Non-EOS Tokens per Window (block_size={cfg.block_size})")
    axes[1].set_xlabel("Content Tokens in Window")
    axes[1].set_ylabel("Window Count")
    axes[1].grid(True, alpha=0.25)
    plt.tight_layout()
    plt.savefig(plot_path, dpi=120)
    plt.close(fig)
    print(f"Saved plot           : {plot_path}")

    print("\n=== 8. GPU Loader Throughput Benchmark (200 batches) ===")
    tps_w0 = benchmark_loader(cfg, num_workers=0, num_batches=args.batches)
    tps_w2 = benchmark_loader(cfg, num_workers=2, num_batches=args.batches)
    print(f"num_workers=0        : {tps_w0:,.0f} tokens/sec")
    print(f"num_workers=2        : {tps_w2:,.0f} tokens/sec")
    print(f"Recommended workers  : {0 if tps_w0 >= tps_w2 else 2}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
