# lm-from-scratch

PyTorch CUDA setup and high-efficiency GPT-style data preprocessing pipeline built on an NVIDIA GPU.

## Folder Layout
- `configs/` — YAML configuration (`data.yaml`) for context `block_size`, `batch_size`, split ratio, and tokenizer.
- `data/raw/` — Cached HuggingFace WikiText-2 raw dataset (or Project Gutenberg fallback `.txt` files).
- `data/processed/` — Contiguous `uint16` memory-mapped binaries (`train.bin`, `val.bin`), `doc_lengths.npy`, and `meta.json`.
- `models/checkpoints/` — Saved model checkpoints during training.
- `models/tokenizers/` — Directory for custom BPE tokenizers.
- `scripts/` — Setup verification (`verify_env.py`), preprocessing (`prepare_data.py`), PyTorch memmap `Dataset` (`dataset.py`), inspection/benchmarking (`inspect_data.py`), and training placeholders.
- `notebooks/` — Exploratory notebooks.
- `outputs/plots/` — Generated diagnostics plots (`smoke_test.png`, `token_stats.png`).
- `tests/` — Automated `pytest` verification suite (`test_pipeline.py`).

## Environment Setup & Activation
```powershell
cd lm-from-scratch
.\.venv\Scripts\Activate.ps1
python scripts/verify_env.py
```

To rebuild packages in a fresh `.venv`:
```powershell
pip install torch --index-url https://download.pytorch.org/whl/cu126
pip install -r requirements.txt
```

## Data Pipeline & Verification
```powershell
python scripts/prepare_data.py
python scripts/inspect_data.py
pytest tests/test_pipeline.py -v
```
