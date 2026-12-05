"""Download, clean, GPT-2 BPE tokenize, and split WikiText-2 (or Gutenberg fallback) into uint16 memmap files."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import time
import urllib.request
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from datasets import Dataset, DownloadConfig, concatenate_datasets, load_dataset
from transformers import AutoTokenizer, PreTrainedTokenizerBase


@dataclass
class DataConfig:
    block_size: int = 256
    batch_size: int = 32
    split: float = 0.8
    seed: int = 1337
    num_workers: int = 0
    num_proc: int = 1
    tokenizer_name: str = "gpt2"
    custom_tokenizer_dir: str = "models/tokenizers"
    raw_dir: str = "data/raw"
    processed_dir: str = "data/processed"
    outputs_dir: str = "outputs/plots"


GUTENBERG_FALLBACK_BOOKS = [
    ("pride_and_prejudice.txt", "https://www.gutenberg.org/cache/epub/1342/pg1342.txt"),
    ("frankenstein.txt", "https://www.gutenberg.org/cache/epub/84/pg84.txt"),
    ("dracula.txt", "https://www.gutenberg.org/cache/epub/345/pg345.txt"),
    ("moby_dick.txt", "https://www.gutenberg.org/cache/epub/2701/pg2701.txt"),
]

GUTENBERG_START_RE = re.compile(r"\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK.*?\*\*\*", re.IGNORECASE | re.DOTALL)
GUTENBERG_END_RE = re.compile(r"\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK.*", re.IGNORECASE | re.DOTALL)


def load_yaml_config(config_path: Path) -> DataConfig:
    cfg = DataConfig()
    if not config_path.exists():
        return cfg
    for raw_line in config_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        key, val = [part.strip() for part in line.split(":", 1)]
        if not hasattr(cfg, key):
            continue
        current = getattr(cfg, key)
        if isinstance(current, int):
            setattr(cfg, key, int(val))
        elif isinstance(current, float):
            setattr(cfg, key, float(val))
        else:
            setattr(cfg, key, val.strip("'\""))
    return cfg


def _load_tokenizer_source(tok_source: str) -> PreTrainedTokenizerBase:
    try:
        tokenizer = AutoTokenizer.from_pretrained(tok_source, use_fast=True, local_files_only=True)
    except Exception:
        tokenizer = AutoTokenizer.from_pretrained(tok_source, use_fast=True)
    if tokenizer.eos_token_id is None:
        tokenizer.eos_token = "<|endoftext|>"
    return tokenizer


def load_tokenizer(cfg: DataConfig, project_root: Path) -> PreTrainedTokenizerBase:
    custom_dir = project_root / cfg.custom_tokenizer_dir
    if cfg.tokenizer_name == "custom" or (
        custom_dir.exists() and ((custom_dir / "tokenizer.json").exists() or (custom_dir / "tokenizer_config.json").exists())
        and cfg.tokenizer_name == str(custom_dir)
    ):
        tok_source = str(custom_dir)
    else:
        tok_source = cfg.tokenizer_name
    return _load_tokenizer_source(tok_source)


def _strip_gutenberg(text: str) -> str:
    start_m = GUTENBERG_START_RE.search(text)
    if start_m:
        text = text[start_m.end() :]
    end_m = GUTENBERG_END_RE.search(text)
    if end_m:
        text = text[: end_m.start()]
    return text.strip()


def _download_gutenberg_fallback(raw_dir: Path) -> list[str]:
    docs: list[str] = []
    for filename, url in GUTENBERG_FALLBACK_BOOKS:
        target = raw_dir / filename
        if not target.exists():
            req = urllib.request.Request(url, headers={"User-Agent": "FORGEMIND/1.0"})
            with urllib.request.urlopen(req, timeout=15) as resp:
                target.write_bytes(resp.read())
        cleaned = _strip_gutenberg(target.read_text(encoding="utf-8", errors="ignore"))
        lines = [ln.rstrip() for ln in cleaned.splitlines() if ln.strip()]
        if lines:
            docs.append("\n".join(lines))
    return docs


def _wikitext_lines_to_documents(lines: list[str]) -> list[str]:
    """Keep WikiText casing, punctuation, and headings (' = Title = '), dropping empty lines."""
    docs: list[str] = []
    current: list[str] = []
    top_heading_re = re.compile(r"^\s*=\s+[^=].*?\s+=\s*$")

    for raw in lines:
        if not raw or not raw.strip():
            continue
        # Preserve leading/trailing structure of WikiText headings while trimming newline artifacts
        line = raw.rstrip("\r\n")
        if top_heading_re.match(line) and current:
            docs.append("\n".join(current))
            current = [line]
        else:
            current.append(line)
    if current:
        docs.append("\n".join(current))
    return docs


def download_and_clean_documents(cfg: DataConfig, project_root: Path) -> tuple[list[str], str]:
    raw_dir = project_root / cfg.raw_dir
    raw_dir.mkdir(parents=True, exist_ok=True)

    last_exc: Exception | None = None
    for local_only in (True, False):
        for repo_id in ("Salesforce/wikitext", "wikitext"):
            try:
                ds_dict = load_dataset(
                    repo_id,
                    "wikitext-2-raw-v1",
                    cache_dir=str(raw_dir),
                    download_config=DownloadConfig(local_files_only=local_only),
                )
                merged = concatenate_datasets([ds_dict["train"], ds_dict["validation"], ds_dict["test"]])
                docs = _wikitext_lines_to_documents(list(merged["text"]))
                return docs, "wikitext-2-raw-v1"
            except Exception as exc:
                last_exc = exc

    print(f"[prepare_data] WikiText-2 download failed ({last_exc}); falling back to Project Gutenberg.")
    docs = _download_gutenberg_fallback(raw_dir)
    return docs, "gutenberg-fallback"


def _tokenize_batch(batch: dict[str, list[str]], tokenizer_name: str, eos_token_id: int) -> dict[str, list[list[int]]]:
    tok = _load_tokenizer_source(tokenizer_name)
    encoded = tok(batch["text"], add_special_tokens=False, truncation=False)["input_ids"]
    return {"input_ids": [ids + [eos_token_id] for ids in encoded if len(ids) > 0]}


def run_prepare_data(cfg: DataConfig, project_root: Path, force: bool = False) -> dict[str, Any]:
    processed_dir = project_root / cfg.processed_dir
    processed_dir.mkdir(parents=True, exist_ok=True)
    train_bin = processed_dir / "train.bin"
    val_bin = processed_dir / "val.bin"
    meta_path = processed_dir / "meta.json"
    doc_lengths_path = processed_dir / "doc_lengths.npy"

    if not force and train_bin.exists() and val_bin.exists() and meta_path.exists():
        print(f"[prepare_data] Existing processed binaries found in {processed_dir}. Skipping (pass --force to rebuild).")
        return json.loads(meta_path.read_text(encoding="utf-8"))

    t0 = time.perf_counter()
    np.random.seed(cfg.seed)

    if cfg.num_proc > 1:
        os.environ["TOKENIZERS_PARALLELISM"] = "false"
    else:
        os.environ.setdefault("TOKENIZERS_PARALLELISM", "true")

    tokenizer = load_tokenizer(cfg, project_root)
    vocab_size = int(len(tokenizer))
    eos_id = int(tokenizer.eos_token_id)

    docs, source_name = download_and_clean_documents(cfg, project_root)
    if not docs:
        raise RuntimeError("No cleaned documents produced from dataset.")

    hf_ds = Dataset.from_dict({"text": docs})
    tokenized_ds = hf_ds.map(
        _tokenize_batch,
        batched=True,
        batch_size=256,
        num_proc=cfg.num_proc if cfg.num_proc > 1 else None,
        fn_kwargs={"tokenizer_name": cfg.tokenizer_name, "eos_token_id": eos_id},
        remove_columns=["text"],
        desc="Tokenizing corpus (GPT-2 BPE)",
    )

    doc_lists: list[list[int]] = list(tokenized_ds["input_ids"])
    doc_lengths = np.array([len(d) for d in doc_lists], dtype=np.uint32)
    total_tokens = int(doc_lengths.sum())

    if vocab_size > np.iinfo(np.uint16).max:
        raise ValueError(f"vocab_size={vocab_size} exceeds uint16 max (65535).")

    stream = np.empty(total_tokens, dtype=np.uint16)
    cursor = 0
    for ids in doc_lists:
        n = len(ids)
        stream[cursor : cursor + n] = np.asarray(ids, dtype=np.uint16)
        cursor += n

    # Contiguous 80/20 split (never shuffle tokens across train/val boundary)
    split_idx = int(total_tokens * cfg.split)
    train_arr = stream[:split_idx]
    val_arr = stream[split_idx:]

    train_arr.tofile(train_bin)
    val_arr.tofile(val_bin)
    np.save(doc_lengths_path, doc_lengths)

    elapsed = time.perf_counter() - t0
    meta = {
        "source": source_name,
        "tokenizer_name": cfg.tokenizer_name,
        "vocab_size": vocab_size,
        "eos_token_id": eos_id,
        "num_documents": int(len(doc_lengths)),
        "total_tokens": total_tokens,
        "train_tokens": int(len(train_arr)),
        "val_tokens": int(len(val_arr)),
        "actual_split_ratio": round(len(train_arr) / total_tokens, 6),
        "block_size": cfg.block_size,
        "batch_size": cfg.batch_size,
        "seed": cfg.seed,
        "dtype": "uint16",
        "train_sha256": hashlib.sha256(train_arr.tobytes()).hexdigest()[:16],
        "val_sha256": hashlib.sha256(val_arr.tobytes()).hexdigest()[:16],
        "elapsed_sec": round(elapsed, 2),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[prepare_data] Done in {elapsed:.2f}s -> train={len(train_arr):,}, val={len(val_arr):,}, docs={len(doc_lengths):,}")
    return meta


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Prepare tokenized uint16 train/val binaries for GPT training.")
    parser.add_argument("--force", action="store_true", help="Rebuild binaries even if they already exist.")
    parser.add_argument("--block-size", type=int, default=None, help="Context block size (default from config).")
    parser.add_argument("--batch-size", type=int, default=None, help="Training batch size (default from config).")
    parser.add_argument("--split", type=float, default=None, help="Train split ratio (default 0.8).")
    parser.add_argument("--seed", type=int, default=None, help="Random seed (default 1337).")
    parser.add_argument("--tokenizer", type=str, default=None, help="Tokenizer name or local directory.")
    parser.add_argument("--num-proc", type=int, default=None, help="Number of processes for datasets.map.")
    return parser.parse_args()


def main() -> int:
    project_root = Path(__file__).resolve().parents[1]
    cfg = load_yaml_config(project_root / "configs" / "data.yaml")
    args = parse_args()
    if args.block_size is not None:
        cfg.block_size = args.block_size
    if args.batch_size is not None:
        cfg.batch_size = args.batch_size
    if args.split is not None:
        cfg.split = args.split
    if args.seed is not None:
        cfg.seed = args.seed
    if args.tokenizer is not None:
        cfg.tokenizer_name = args.tokenizer
    if args.num_proc is not None:
        cfg.num_proc = args.num_proc

    run_prepare_data(cfg, project_root, force=args.force)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
