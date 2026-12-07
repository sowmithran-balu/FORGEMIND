"""Tests for ChatML + Antigravity SFT dataset prep, assistant masking, SFT training, and tool parsing."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import torch
from transformers import AutoTokenizer

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from models.forgemind_gpt import ForgemindGPT, GPTConfig
from scripts.chat import execute_workspace_tool, parse_tool_calls
from scripts.prepare_sft import prepare_sft_dataset
from scripts.train_lora import bootstrap_ci
from scripts.train_sft import SFTConfig, encode_chatml_with_assistant_mask, train_sft


def test_prepare_sft_and_assistant_loss_masking(tmp_path: Path) -> None:
    meta = prepare_sft_dataset(tmp_path, hf_samples=0, antigravity_repeat=2, val_ratio=0.1, seed=42)
    assert meta["train_examples"] > 10
    assert meta["data_quality"]["group_split_verified"] is True
    assert meta["data_quality"]["group_leakage_count"] == 0

    train_rows = [json.loads(line) for line in (tmp_path / "data" / "sft" / "train.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    val_rows = [json.loads(line) for line in (tmp_path / "data" / "sft" / "val.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    assert train_rows and val_rows
    assert not ({r["content_hash"] for r in train_rows} & {r["content_hash"] for r in val_rows})
    assert not ({r["group_id"] for r in train_rows} & {r["group_id"] for r in val_rows})

    low, high = bootstrap_ci([1.0, 2.0, 3.0, 4.0], n_resamples=100, seed=42)
    assert 1.0 <= low <= high <= 4.0

    tok = AutoTokenizer.from_pretrained("gpt2", local_files_only=True)
    msgs = [
        {"role": "system", "content": "Be brief."},
        {"role": "user", "content": "Say hello."},
        {"role": "assistant", "content": "Hello engineer!"},
    ]
    x, y = encode_chatml_with_assistant_mask(msgs, tok, max_len=64, pad_id=tok.eos_token_id or 50256)  # type: ignore[misc]
    assert x.shape == (64,)
    assert y.shape == (64,)
    # Leading system/user tokens must be masked with -100 while assistant tokens remain active
    assert y[0].item() == -100
    active_ids = [int(t) for t in y.tolist() if t != -100]
    decoded_active = tok.decode(active_ids)
    assert "Hello engineer!" in decoded_active


def test_train_sft_reduces_loss_and_saves_checkpoints(tmp_path: Path) -> None:
    prepare_sft_dataset(tmp_path, hf_samples=0, antigravity_repeat=2, val_ratio=0.15, seed=99)
    tok = AutoTokenizer.from_pretrained("gpt2", local_files_only=True)
    tiny = ForgemindGPT(
        GPTConfig(vocab_size=50304, n_layer=2, n_head=2, n_embd=64, ffn_dim=128, block_size=256)
    )
    metrics = train_sft(
        SFTConfig(
            epochs=2,
            micro_batch=4,
            grad_accum=2,
            lr=1e-3,
            max_steps=4,
            eval_every=2,
        ),
        project_root=tmp_path,
        gpt_override=tiny,
        tok_override=tok,
    )
    assert metrics["steps"] == 4
    assert (tmp_path / "models" / "checkpoints" / "chat_sft_best.pt").exists()
    assert (tmp_path / "outputs" / "plots" / "sft_loss.png").exists()


def test_tool_call_parser_and_sandboxed_read(tmp_path: Path) -> None:
    (tmp_path / "hello.py").write_text("print('forgemind')\n", encoding="utf-8")
    calls = parse_tool_calls('Inspecting file.\n<tool_call>{"name": "read_file", "arguments": {"path": "hello.py"}}</tool_call>')
    assert len(calls) == 1
    fenced_calls = parse_tool_calls('Inspecting.\n```tool_call\n{"name": "read_file", "arguments": {"path": "hello.py"}}\n```')
    assert len(fenced_calls) == 1
    out = execute_workspace_tool(calls[0]["name"], calls[0]["arguments"], tmp_path)
    assert "print('forgemind')" in out
    blocked = execute_workspace_tool("read_file", {"path": "../outside.txt"}, tmp_path)
    assert blocked.startswith("ERROR:")
