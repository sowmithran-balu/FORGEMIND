"""Environment and NVIDIA CUDA GPU verification script for lm-from-scratch."""

from __future__ import annotations

import os
import platform
import sys
import time
from pathlib import Path

os.environ.setdefault("MPLCONFIGDIR", str(Path(__file__).resolve().parents[1] / "outputs" / ".mplconfig"))
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
import torch.nn as nn
from tqdm import tqdm


def _pkg_version(name: str) -> str:
    try:
        mod = __import__(name)
        return str(getattr(mod, "__version__", "unknown"))
    except Exception as exc:
        return f"NOT INSTALLED ({exc})"


def main() -> int:
    print("=== System & Python ===")
    print(f"Python:   {sys.version.split()[0]} ({platform.architecture()[0]})")
    print(f"OS:       {platform.platform()}")
    print(f"Exec:     {sys.executable}")

    print("\n=== Package Versions ===")
    for pkg in ("torch", "transformers", "datasets", "tokenizers", "numpy", "matplotlib", "tqdm", "accelerate"):
        print(f"{pkg:14s}: {_pkg_version(pkg)}")

    print("\n=== CUDA & GPU Status ===")
    cuda_ok = torch.cuda.is_available()
    print(f"torch.cuda.is_available() : {cuda_ok}")
    print(f"torch.version.cuda        : {torch.version.cuda}")
    print(f"cuDNN version             : {torch.backends.cudnn.version()}")

    if not cuda_ok:
        print("\nFAIL: torch.cuda.is_available() is False.")
        if "+cpu" in torch.__version__:
            print("Diagnosis: CPU-only PyTorch build detected (+cpu). Reinstall with --index-url https://download.pytorch.org/whl/cu126")
        return 1

    gpu_count = torch.cuda.device_count()
    print(f"GPU count                 : {gpu_count}")
    for idx in range(gpu_count):
        props = torch.cuda.get_device_properties(idx)
        vram_gb = props.total_memory / (1024 ** 3)
        print(
            f"GPU[{idx}] Name               : {props.name} | VRAM: {vram_gb:.2f} GB | "
            f"Compute Capability: {props.major}.{props.minor}"
        )
    print(f"bf16 supported            : {torch.cuda.is_bf16_supported()}")

    device = torch.device("cuda:0")

    print("\n=== Matmul Benchmark (4096 x 4096 on CUDA) ===")
    a = torch.randn((4096, 4096), device=device, dtype=torch.float16)
    b = torch.randn((4096, 4096), device=device, dtype=torch.float16)
    _ = a @ b  # warmup
    torch.cuda.synchronize()
    t0 = time.perf_counter()
    c = a @ b
    torch.cuda.synchronize()
    dt_ms = (time.perf_counter() - t0) * 1000.0
    print(f"4096x4096 fp16 matmul     : {dt_ms:.2f} ms (output norm={c.float().norm().item():.2f})")

    print("\n=== 20-Step GPU Training Smoke Test ===")
    torch.manual_seed(42)
    model = nn.Sequential(
        nn.Linear(256, 512),
        nn.GELU(),
        nn.Linear(512, 256),
    ).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3)
    criterion = nn.MSELoss()

    losses: list[float] = []
    for _ in tqdm(range(20), desc="Smoke Train (GPU)", ncols=80):
        x = torch.randn((32, 256), device=device)
        target = torch.randn((32, 256), device=device)
        optimizer.zero_grad(set_to_none=True)
        out = model(x)
        loss = criterion(out, target)
        loss.backward()
        optimizer.step()
        losses.append(float(loss.item()))

    torch.cuda.synchronize()
    print(f"Initial loss: {losses[0]:.4f} -> Final loss: {losses[-1]:.4f}")

    project_root = Path(__file__).resolve().parents[1]
    plot_path = project_root / "outputs" / "plots" / "smoke_test.png"
    plot_path.parent.mkdir(parents=True, exist_ok=True)
    plt.figure(figsize=(6, 4))
    plt.plot(range(1, len(losses) + 1), losses, marker="o", linewidth=1.8)
    plt.title("GPU Smoke Test Loss Curve (20 Steps)")
    plt.xlabel("Step")
    plt.ylabel("MSE Loss")
    plt.grid(True, alpha=0.3)
    plt.tight_layout()
    plt.savefig(plot_path, dpi=120)
    plt.close()
    print(f"Saved smoke test plot     : {plot_path}")

    print("\nPASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
