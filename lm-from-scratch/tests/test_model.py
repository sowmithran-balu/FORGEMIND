"""Automated PyTorch tests for ForgemindGPT presets, causality, weight tying, GPU overfit, and meta device."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
import torch

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from models.forgemind_gpt import ForgemindGPT, get_preset, load_checkpoint, save_checkpoint
from models.forgemind_gpt.estimate import count_parameters_meta


def test_preset_parameter_counts() -> None:
    p42 = count_parameters_meta(get_preset("forgemind-42m"))
    assert 42_000_000 * 0.95 <= p42 <= 42_000_000 * 1.05, f"42m preset={p42}"

    p1b_gelu = count_parameters_meta(get_preset("forgemind-1b", activation="gelu"))
    assert 950_000_000 <= p1b_gelu <= 1_050_000_000, f"1b gelu={p1b_gelu}"

    p1b_swiglu = count_parameters_meta(get_preset("forgemind-1b", activation="swiglu"))
    assert 950_000_000 <= p1b_swiglu <= 1_050_000_000, f"1b swiglu={p1b_swiglu}"


def test_forward_shape_loss_and_weight_tying() -> None:
    cfg = get_preset("forgemind-42m", vocab_size=256, n_layer=2, n_embd=128, n_head=2, ffn_dim=256, block_size=32)
    model = ForgemindGPT(cfg)
    assert model.lm_head.weight.data_ptr() == model.wte.weight.data_ptr()

    idx = torch.randint(0, cfg.vocab_size, (2, 16))
    targets = torch.randint(0, cfg.vocab_size, (2, 16))
    logits, loss = model(idx, targets)
    assert logits.shape == (2, 16, cfg.vocab_size)
    assert loss is not None and torch.isfinite(loss)


def test_causality_future_tokens_do_not_affect_past_logits() -> None:
    for pos_emb in ("learned", "rope"):
        cfg = get_preset(
            "forgemind-42m",
            vocab_size=128,
            n_layer=2,
            n_embd=128,
            n_head=2,
            ffn_dim=256,
            block_size=32,
            pos_emb=pos_emb,
            dropout=0.0,
        )
        model = ForgemindGPT(cfg)
        model.eval()
        idx1 = torch.randint(0, 128, (1, 16))
        idx2 = idx1.clone()
        idx2[0, 10:] = (idx2[0, 10:] + 17) % 128
        with torch.no_grad():
            out1, _ = model(idx1)
            out2, _ = model(idx2)
        assert torch.allclose(out1[:, :10, :], out2[:, :10, :], atol=1e-5)


def test_1b_preset_builds_on_meta_without_gpu_alloc() -> None:
    before = torch.cuda.memory_allocated(0) if torch.cuda.is_available() else 0
    with torch.device("meta"):
        model = ForgemindGPT(get_preset("forgemind-1b"))
        assert model.num_parameters() > 950_000_000
    after = torch.cuda.memory_allocated(0) if torch.cuda.is_available() else 0
    assert before == after


def test_checkpoint_save_and_load_exact_logits(tmp_path: Path) -> None:
    cfg = get_preset("forgemind-42m", vocab_size=256, n_layer=2, n_embd=128, n_head=2, ffn_dim=256, block_size=32)
    model = ForgemindGPT(cfg)
    model.eval()
    idx = torch.randint(0, 256, (2, 12))
    with torch.no_grad():
        logits_before, _ = model(idx)

    ckpt_path = save_checkpoint(model, tmp_path / "test.pt")
    restored = load_checkpoint(ckpt_path, map_location="cpu")
    restored.eval()
    with torch.no_grad():
        logits_after, _ = restored(idx)
    assert torch.allclose(logits_before, logits_after, atol=1e-6)


@pytest.mark.skipif(not torch.cuda.is_available(), reason="Requires NVIDIA CUDA GPU")
def test_42m_overfits_single_batch_on_gpu() -> None:
    torch.manual_seed(1337)
    device = torch.device("cuda:0")
    cfg = get_preset("forgemind-42m", block_size=64, dropout=0.0)
    model = ForgemindGPT(cfg).to(device)
    optimizer = model.configure_optimizers(learning_rate=6e-4, device_type="cuda")

    x = torch.randint(0, cfg.vocab_size, (2, 64), device=device)
    y = torch.roll(x, shifts=-1, dims=1)

    model.train()
    final_loss = 999.0
    for _ in range(200):
        optimizer.zero_grad(set_to_none=True)
        with torch.amp.autocast("cuda", dtype=torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16):
            _, loss = model(x, y)
        assert loss is not None
        loss.backward()
        optimizer.step()
        final_loss = float(loss.item())
        if final_loss < 0.05:
            break

    assert final_loss < 0.1, f"Failed to overfit 42m batch cleanly: final_loss={final_loss}"
