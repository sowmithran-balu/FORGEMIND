# FORGEMIND GPT Model Sizing & Hardware Reality Check

Measured on local hardware using `python -m models.forgemind_gpt.estimate --preset forgemind-1b --micro-batch 2`:

- **GPU**: `NVIDIA GeForce RTX 3050 Laptop GPU`
- **Total VRAM**: `4.00 GB` (`Free VRAM at check time: 3.23 GB`)

## Estimate Output (`forgemind-1b`, `micro_batch=2`, `block_size=2048`)

```text
  FP32 (ckpt=off): weights=3.57GB, grads=3.57GB, opt=7.14GB, act=39.49GB -> total=53.77GB vs GPU 4.00GB => DOES NOT FIT (margin -49.77 GB)
  AMP (ckpt=off): weights=1.79GB, grads=1.79GB, opt=10.71GB, act=19.74GB -> total=34.02GB vs GPU 4.00GB => DOES NOT FIT (margin -30.03 GB)
  AMP (ckpt=on): weights=1.79GB, grads=1.79GB, opt=10.71GB, act=0.91GB -> total=15.19GB vs GPU 4.00GB => DOES NOT FIT (margin -11.20 GB)
```

## All Presets Comparison

| Preset | Params | Mode | Grad Ckpt | Weights+Grads+Opt | Activations | Total | Status (vs 4.00 GB) | Chinchilla Optimal Tokens |
|---|---:|---|---:|---:|---:|---:|---|---:|
| `forgemind-42m` | 41.82M | fp32 | no | 0.62 GB | 0.56 GB | 1.18 GB | FITS (`+2.82 GB`) | 0.84B |
| `forgemind-42m` | 41.82M | fp16/bf16 AMP | no | 0.62 GB | 0.28 GB | 0.90 GB | FITS (`+3.10 GB`) | 0.84B |
| `forgemind-42m` | 41.82M | fp16/bf16 AMP | yes | 0.62 GB | 0.03 GB | 0.65 GB | FITS (`+3.35 GB`) | 0.84B |
| `forgemind-100m` | 80.13M | fp32 | no | 1.19 GB | 2.35 GB | 3.55 GB | FITS* (`+0.45 GB` total; tight vs 3.23 GB free) | 1.60B |
| `forgemind-100m` | 80.13M | fp16/bf16 AMP | no | 1.19 GB | 1.18 GB | 2.37 GB | FITS (`+1.63 GB`) | 1.60B |
| `forgemind-100m` | 80.13M | fp16/bf16 AMP | yes | 1.19 GB | 0.10 GB | 1.30 GB | FITS (`+2.70 GB`) | 1.60B |
| `forgemind-1b` | 958.37M | fp32 | no | 14.28 GB | 39.49 GB | 53.77 GB | DOES NOT FIT (`-49.77 GB`) | 19.17B |
| `forgemind-1b` | 958.37M | fp16/bf16 AMP | no | 14.28 GB | 19.74 GB | 34.02 GB | DOES NOT FIT (`-30.03 GB`) | 19.17B |
| `forgemind-1b` | 958.37M | fp16/bf16 AMP | yes | 14.28 GB | 0.91 GB | 15.19 GB | DOES NOT FIT (`-11.20 GB`) | 19.17B |

## Why `forgemind-1b` Cannot Train From Scratch on RTX 3050 4 GB

Even with `micro_batch=2`, bf16/fp16 mixed precision, and activation checkpointing enabled, static model + AdamW optimizer state (`14.28 GB`) alone exceeds 4.00 GB by over 3.5x. Pretraining 1B to Chinchilla optimality (`~19.17B` tokens) also requires massive compute-hours beyond laptop thermal/power budgets.

## Practical Paths

1. **Local RTX 3050 4 GB pretraining & architecture experiments**: Use `forgemind-42m` (cleanly fits in `0.65–0.90 GB` AMP) or `forgemind-100m` with AMP + gradient checkpointing (`1.30 GB`) and gradient accumulation.
2. **Pretraining `forgemind-1b`**: Rent a >=24 GB GPU (e.g., RTX 4090 / A10G / L4 / A100 40–80 GB) or multi-GPU node with FSDP/ZeRO; `AMP + grad_checkpointing` fits comfortably on 24 GB (`15.19 GB` vs `24 GB`).
3. **Domain adaptation on 4 GB VRAM**: Do not pretrain 1B from scratch locally; instead load an existing pretrained open-weight 0.5B–1.5B checkpoint in 4-bit NF4 and fine-tune adapters via **QLoRA** / **LoRA** with small context lengths (`512–1024`).
