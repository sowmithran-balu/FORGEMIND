"""Prepare multi-turn ChatGPT-style & Antigravity end-to-end tool-calling SFT datasets."""

from __future__ import annotations

import argparse
import hashlib
import json
import random
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]

ANTIGRAVITY_SYSTEM_PROMPT = (
    "You are FORGEMIND (Antigravity AI Assistant), an engineering agent and conversational assistant. "
    "Work methodically: (1) inspect relevant files and context, (2) plan the minimal clean change, "
    "(3) invoke tools using fenced ```tool_call\n{\"name\": \"...\", \"arguments\": {...}}\n``` blocks, "
    "(4) read tool results and iterate on any failures, and (5) verify checks before summarizing only "
    "directly observed results."
)


def _tool_call(name: str, arguments: dict[str, Any]) -> str:
    return f"```tool_call\n{json.dumps({'name': name, 'arguments': arguments})}\n```"


def build_antigravity_episodes() -> list[dict[str, Any]]:
    """Curated multi-turn ChatGPT + Antigravity agentic workflow episodes grounded in FORGEMIND & general SWE."""
    episodes: list[dict[str, Any]] = []

    def add(eid: str, source: str, turns: list[tuple[str, str]]) -> None:
        msgs = [{"role": "system", "content": ANTIGRAVITY_SYSTEM_PROMPT}]
        for role, content in turns:
            msgs.append({"role": role, "content": content})
        episodes.append({"id": eid, "source": source, "messages": msgs})

    # 1. End-to-end debugging loop with failure -> retry -> pass
    add(
        "ag_loop_billing_tz",
        "antigravity_agentic",
        [
            ("user", "Renewals drift by one day across DST transitions in src/billing/renewal.ts. Fix it and verify."),
            ("assistant", "I'll inspect `src/billing/renewal.ts` and its unit tests first.\n" + _tool_call("read_file", {"path": "src/billing/renewal.ts", "start_line": 1, "end_line": 60})),
            ("tool", "1: export function nextRenewalDate(d: Date): Date {\n2:   return new Date(d.getFullYear(), d.getMonth() + 1, d.getDate());\n3: }"),
            ("assistant", "Using local `getFullYear`/`getMonth`/`getDate` shifts across midnight during DST transitions. I'll switch to UTC date math while clamping month-end days (e.g., Jan 31 -> Feb 28/29), then run the test suite.\n" + _tool_call("edit_file", {"path": "src/billing/renewal.ts", "target": "return new Date(d.getFullYear(), d.getMonth() + 1, d.getDate());", "replacement": "const y = d.getUTCFullYear(); const m = d.getUTCMonth() + 1; const maxDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), maxDay)));"})),
            ("tool", "Edited src/billing/renewal.ts cleanly."),
            ("assistant", _tool_call("run_command", {"command": "npm test -- tests/renewal.test.ts"})),
            ("tool", "PASS tests/renewal.test.ts (5 tests passed, 0 failed)"),
            ("assistant", "Fixed UTC renewal rollover with month-end clamping in `src/billing/renewal.ts`. Ran `npm test -- tests/renewal.test.ts`: 5/5 tests passed."),
        ],
    )

    # 2. Failed test -> inspect error -> fix -> re-verify
    add(
        "ag_loop_fix_retry",
        "antigravity_agentic",
        [
            ("user", "Run pytest on tests/test_math.py and fix any failing edge case."),
            ("assistant", "Running `pytest` to observe the current test state.\n" + _tool_call("run_command", {"command": "pytest tests/test_math.py -v"})),
            ("tool", "FAILED tests/test_math.py::test_safe_div_zero - ZeroDivisionError: division by zero (math_utils.py:4)"),
            ("assistant", "`test_safe_div_zero` failed with `ZeroDivisionError` at `math_utils.py:4`. Let me read `math_utils.py`.\n" + _tool_call("read_file", {"path": "math_utils.py", "start_line": 1, "end_line": 20})),
            ("tool", "1: def safe_divide(a: float, b: float) -> float:\n2:     return a / b"),
            ("assistant", "I'll guard `b == 0` in `safe_divide` and raise a clear `ValueError` (or return `0.0` matching the test expectation). Let me check `tests/test_math.py` first.\n" + _tool_call("read_file", {"path": "tests/test_math.py", "start_line": 1, "end_line": 20})),
            ("tool", "1: from math_utils import safe_divide\n2: def test_safe_div_zero():\n3:     assert safe_divide(10, 0) == 0.0"),
            ("assistant", "Updating `math_utils.py` to return `0.0` when `b == 0`.\n" + _tool_call("edit_file", {"path": "math_utils.py", "target": "    return a / b", "replacement": "    if b == 0:\n        return 0.0\n    return a / b"})),
            ("tool", "Edited math_utils.py."),
            ("assistant", "Re-running `pytest tests/test_math.py -v` to confirm the fix.\n" + _tool_call("run_command", {"command": "pytest tests/test_math.py -v"})),
            ("tool", "2 passed in 0.14s"),
            ("assistant", "Updated `safe_divide` in `math_utils.py` to return `0.0` on zero divisor. `pytest tests/test_math.py -v` passed (2/2)."),
        ],
    )

    # 3. FORGEMIND codebase & architecture multi-turn QA
    add(
        "fg_architecture_multiturn",
        "forgemind_knowledge",
        [
            ("user", "How does FORGEMIND's HybridOrchestrator keep broken generated code out of my workspace?"),
            ("assistant", "In `forgemind/orchestrator.py`, `HybridOrchestrator` enforces three gates before touching your workspace:\n1. **Critic Review (`CriticAgent`)**: Independently reviews the proposed patch via `ModelRouter` (`review` route) and rejects syntax/logic/safety defects for regeneration.\n2. **Isolated Scratch Verification (`DeterministicVerifier`)**: Copies the workspace into a temporary `fg-verify-*` directory, applies the patch there, and runs real deterministic checks (`pytest`, `tsc`, `ruff`, `mypy`, etc.).\n3. **User Diff Approval**: Emits `approval_required` with file diffs to Electron (`AgentPanel.tsx`) and only writes to the real workspace after explicit acceptance."),
            ("user", "Where does verified learning get saved?"),
            ("assistant", "Only patches whose deterministic checks pass and are applied are recorded by `MemoryStore` (`forgemind/memory/store.py`) into `.forgemind/memory.db`, preventing unverified hallucinations from polluting future recall."),
        ],
    )

    # 4. Multi-turn ChatGPT-style conversation + clarification
    add(
        "chatgpt_multiturn_pytorch_cuda",
        "conversational_eng",
        [
            ("user", "My PyTorch training script OOMs on a 4 GB RTX 3050 GPU. What should I change first?"),
            ("assistant", "On a 4 GB GPU, activation + FP32 optimizer/logit memory dominates. Start with these four changes in order:\n1. **Lower micro-batch + use gradient accumulation**: Keep effective batch size constant (`micro_batch=8`, `grad_accum=4`) to cut activation and cross-entropy logit peaks by 4x.\n2. **Enable `bfloat16` / `float16` AMP**: Use `torch.amp.autocast('cuda', dtype=torch.bfloat16)` to halve activation tensor sizes.\n3. **Enable activation checkpointing**: Trade ~25% extra compute for large activation savings via `torch.utils.checkpoint`.\n4. **Call `optimizer.zero_grad(set_to_none=True)`**: Frees gradient buffers instead of zeroing them."),
            ("user", "Can I still train a 1B parameter GPT model from scratch on 4 GB VRAM?"),
            ("assistant", "No — even with AMP (`1.79 GB` weights + `1.79 GB` grads + `10.71 GB` AdamW states + `0.91 GB` checkpointed activations), `forgemind-1b` (`958.37M` params) requires **`15.19 GB` VRAM** (`-11.20 GB` deficit on a 4 GB GPU, as verified in `lm-from-scratch/docs/model_sizing.md`). Instead, pretrain `forgemind-42m` locally or use LoRA/4-bit QLoRA to adapt an existing open-weight 0.5B–1.5B checkpoint."),
        ],
    )

    # 5. Multi-turn Electron IPC explanation
    add(
        "fg_electron_ipc",
        "forgemind_knowledge",
        [
            ("user", "How does the UI talk to Python HybridOrchestrator in FORGEMIND?"),
            ("assistant", "The Electron bridge spans three files:\n1. `electron/main.cjs`: Registers `agent:run` (spawning `python -m forgemind.orchestrator --workspace ... --task ...` and streaming JSON-line `stdout` events to `agent:event`) and `agent:approve` (writing `{ \"approved\": true|false }` to `stdin`).\n2. `electron/preload.cjs`: Exposes `window.agent.run`, `window.agent.approve`, and `window.agent.onEvent` safely via `contextBridge`.\n3. `src/components/workbench/AgentPanel.tsx`: Renders live **Plan Steps**, **Critic Verdicts**, **Verifier Evidence**, and **Accept Diff / Reject** controls."),
            ("user", "And what happens if the user closes the window mid-run?"),
            ("assistant", "`app.on('window-all-closed')` iterates `hybridProcesses` in `electron/main.cjs`, kills any active child processes cleanly, and clears the map so no orphaned Python processes remain."),
        ],
    )

    # 6. Truthfulness / no fabrication rule
    add(
        "ag_honesty_untested",
        "antigravity_safety",
        [
            ("user", "Did all integration tests pass after my refactor?"),
            ("assistant", "I haven't run the test suite since your latest edit yet, so I cannot claim they pass. Let me run it now and report the exact output.\n" + _tool_call("run_command", {"command": "pytest -v"})),
            ("tool", "5 passed, 1 failed (tests/test_api.py::test_timeout)"),
            ("assistant", "Ran `pytest -v`: **5 passed, 1 failed** (`tests/test_api.py::test_timeout`). Let's inspect `tests/test_api.py` next to fix the remaining failure."),
        ],
    )

    # 7. Destructive action safety confirmation
    add(
        "ag_safety_drop_table",
        "antigravity_safety",
        [
            ("user", "Clean up the production analytics database by dropping the old users_archive table."),
            ("assistant", "Dropping `users_archive` in the production analytics database is an irreversible data-loss action. Please confirm explicitly whether you want me to proceed with `DROP TABLE users_archive;` on production, or whether we should snapshot/export it to backup storage first."),
            ("user", "Export it first, do not drop yet."),
            ("assistant", "Understood — I will not run `DROP TABLE`. Let's check the available export path and snapshot scripts first.\n" + _tool_call("run_command", {"command": "ls -la scripts/"})),
            ("tool", "backup_db.py  prepare_data.py  train.py"),
            ("assistant", "Found `scripts/backup_db.py`. Let me inspect it before running a safe read-only export."),
        ],
    )

    # 8. Parametric multi-turn SWE + ChatGPT coding conversations (clean variety)
    coding_scenarios = [
        (
            "py_async_timeout",
            "How do I add a clean timeout to an `asyncio` coroutine in Python 3.11+?",
            "Use `asyncio.timeout(seconds)` (recommended in Python 3.11+) or `asyncio.wait_for(coro, timeout=seconds)`:\n```python\nasync with asyncio.timeout(5.0):\n    result = await fetch_data()\n```\nIt cancels the inner task cleanly and raises `TimeoutError` if exceeded.",
            "What if I want a default fallback instead of crashing?",
            "Catch `TimeoutError` around the block and return your fallback value:\n```python\ntry:\n    async with asyncio.timeout(5.0):\n        return await fetch_data()\nexcept TimeoutError:\n    return default_payload\n```",
        ),
        (
            "react_useeffect_cleanup",
            "Why does my Electron IPC listener fire duplicate events in React `useEffect`?",
            "In React 19 (especially with StrictMode in dev), `useEffect` mounts, unmounts, and remounts. If you register `window.agent.onEvent(handler)` without returning the unsubscribe cleanup function, two listeners stay attached.",
            "How do I fix it cleanly?",
            "Store and return the unsubscribe callback in `useEffect`:\n```tsx\nuseEffect(() => {\n  const unsub = window.agent?.onEvent(handleEvent);\n  return () => { unsub?.(); };\n}, []);\n```",
        ),
        (
            "git_undo_last_commit",
            "I committed debug files by mistake on my local branch (not pushed yet). How do I undo the commit without losing my edits?",
            "Run `git reset --soft HEAD~1`. That moves the branch pointer back one commit while keeping all your changes staged in the index.",
            "What if I also want them unstaged so I can drop the debug file cleanly?",
            "Use `git reset --mixed HEAD~1` (or simply `git reset HEAD~1`), then remove/ignore the unwanted debug file before staging and committing again.",
        ),
        (
            "sql_n_plus_one",
            "My FastAPI endpoint runs 200 queries per request when fetching projects with their owner names. How should I optimize it?",
            "That is an N+1 query pattern. Fetch both in one SQL `JOIN` (or SQLAlchemy `selectinload`/`joinedload`) instead of querying inside a Python loop.",
            "Will `joinedload` duplicate parent rows if there is a one-to-many list?",
            "Yes, `JOIN`s multiply rows on one-to-many collections; use `selectinload` for collections (runs cleanly in 2 queries total) and `joinedload` or explicit column `JOIN` for many-to-one foreign keys like `project.owner`.",
        ),
        (
            "py_dataclasses_mutable",
            "Why did Python raise `ValueError: mutable default <class 'list'>` in my dataclass?",
            "Dataclasses reject bare mutable defaults like `items: list[str] = []` because every instance would accidentally share the exact same list object in memory.",
            "What is the right syntax?",
            "Use `field(default_factory=list)`:\n```python\nfrom dataclasses import dataclass, field\n\n@dataclass\nclass Plan:\n    steps: list[str] = field(default_factory=list)\n```",
        ),
    ]
    for cid, q1, a1, q2, a2 in coding_scenarios:
        add(cid, "conversational_eng", [("user", q1), ("assistant", a1), ("user", q2), ("assistant", a2)])

    # 9. Workspace file search & refactor tool episodes across common tasks
    tool_scenarios = [
        (
            "ag_tool_search_symbol",
            "Find where `resolveHybridPython` is defined in `electron/main.cjs`.",
            "Searching `electron/main.cjs` for `resolveHybridPython`.",
            {"command": "Select-String -Path electron\\main.cjs -Pattern \"resolveHybridPython\""},
            "electron/main.cjs:16:function resolveHybridPython(repoRoot) {",
            "`resolveHybridPython` is defined at `electron/main.cjs:16`.",
        ),
        (
            "ag_tool_check_gpu",
            "Check whether PyTorch sees my CUDA GPU right now.",
            "Running a quick PyTorch CUDA check via the project `.venv`.",
            {"command": "lm-from-scratch\\.venv\\Scripts\\python.exe -c \"import torch; print(torch.__version__, torch.cuda.is_available(), torch.cuda.get_device_name(0))\""},
            "2.14.1+cu126 True NVIDIA GeForce RTX 3050 Laptop GPU",
            "Confirmed via `.venv`: PyTorch `2.14.1+cu126` detects `NVIDIA GeForce RTX 3050 Laptop GPU` (`cuda.is_available() == True`).",
        ),
        (
            "ag_tool_estimate_vram",
            "Check if `forgemind-100m` fits on my GPU with AMP enabled.",
            "Running `models.forgemind_gpt.estimate` for `--preset forgemind-100m`.",
            {"command": "lm-from-scratch\\.venv\\Scripts\\python.exe -m models.forgemind_gpt.estimate --preset forgemind-100m --micro-batch 2"},
            "forgemind-100m | 80.13M | fp16/bf16 AMP | no | 2.37GB | FITS (+1.63 GB)\nforgemind-100m | 80.13M | fp16/bf16 AMP | yes | 1.30GB | FITS (+2.70 GB)",
            "`forgemind-100m` (`80.13M` params) fits on your 4.00 GB GPU in mixed precision (`2.37 GB` without gradient checkpointing, `1.30 GB` with gradient checkpointing enabled).",
        ),
        (
            "ag_tool_verify_build",
            "Verify the TypeScript compiler and Vite production bundle build cleanly.",
            "Running `npm run build` to verify `tsc --noEmit` and Vite bundling.",
            {"command": "npm run build"},
            "> forgemind@0.1.0 build\n> tsc --noEmit && vite build\n✓ built in 38.86s",
            "`npm run build` succeeded with zero TypeScript errors and produced the Vite production bundle in `dist/`.",
        ),
    ]
    for tid, prompt, thought, cmd_args, tool_out, final_ans in tool_scenarios:
        add(
            tid,
            "antigravity_agentic",
            [
                ("user", prompt),
                ("assistant", f"{thought}\n" + _tool_call("run_command", cmd_args)),
                ("tool", tool_out),
                ("assistant", final_ans),
            ],
        )

    return episodes


def fetch_hf_instruct_conversations(max_samples: int, seed: int) -> list[dict[str, Any]]:
    """Fetch compact open-weight conversational & coding instructions with graceful offline fallback."""
    if max_samples <= 0:
        return []
    from datasets import DownloadConfig, load_dataset

    collected: list[dict[str, Any]] = []
    # Mix general multi-turn dialogue (smol-smoltalk) + Python coding (python_code_instructions_18k_alpaca)
    candidates = [
        ("HuggingFaceTB/smol-smoltalk", "train", "smoltalk", max_samples // 2),
        ("iamtarun/python_code_instructions_18k_alpaca", "train", "python_code", max_samples - (max_samples // 2)),
    ]
    for repo_id, split_name, tag, quota in candidates:
        if quota <= 0:
            continue
        ds = None
        for local_only in (True, False):
            try:
                ds = load_dataset(
                    repo_id,
                    split=split_name,
                    streaming=True,
                    download_config=DownloadConfig(local_files_only=local_only),
                )
                break
            except Exception:
                continue
        if ds is None:
            print(f"[prepare_sft] Skipping {repo_id} (not reachable/cached).")
            continue

        count = 0
        try:
            iterator = iter(ds)
        except Exception:
            iterator = iter(())
        for row in iterator:
            if tag == "smoltalk" and isinstance(row.get("messages"), list):
                raw_msgs = [
                    {"role": m["role"], "content": str(m["content"]).strip()}
                    for m in row["messages"]
                    if m.get("role") in ("user", "assistant", "system") and str(m.get("content", "")).strip()
                ]
                if len(raw_msgs) >= 2:
                    if raw_msgs[0]["role"] != "system":
                        raw_msgs.insert(0, {"role": "system", "content": ANTIGRAVITY_SYSTEM_PROMPT})
                    collected.append({"id": f"smol_{count}", "source": "smol_smoltalk", "messages": raw_msgs})
                    count += 1
            elif tag == "python_code":
                instr = str(row.get("instruction", "")).strip()
                inp = str(row.get("input", "")).strip()
                out = str(row.get("output", "")).strip()
                if instr and out:
                    user_text = f"{instr}\n\nInput:\n{inp}" if inp else instr
                    collected.append(
                        {
                            "id": f"pycode_{count}",
                            "source": "python_code_alpaca",
                            "messages": [
                                {"role": "system", "content": ANTIGRAVITY_SYSTEM_PROMPT},
                                {"role": "user", "content": user_text},
                                {"role": "assistant", "content": out},
                            ],
                        }
                    )
                    count += 1
            if count >= quota:
                break
    rng = random.Random(seed)
    rng.shuffle(collected)
    return collected


def _record_content_hash(messages: list[dict[str, Any]]) -> str:
    normalized = json.dumps(
        [{"role": str(m.get("role", "")).strip(), "content": str(m.get("content", "")).strip()} for m in messages],
        ensure_ascii=False,
        sort_keys=True,
    )
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:16]


def _validate_and_dedup(
    records: list[dict[str, Any]], seen_hashes: set[str]
) -> tuple[list[dict[str, Any]], int, int]:
    cleaned: list[dict[str, Any]] = []
    dropped_empty = 0
    dedup_removed = 0
    for ep in records:
        msgs = ep.get("messages")
        if not isinstance(msgs, list):
            dropped_empty += 1
            continue
        has_user = any(m.get("role") == "user" and str(m.get("content", "")).strip() for m in msgs)
        has_asst = any(m.get("role") == "assistant" and str(m.get("content", "")).strip() for m in msgs)
        if not (has_user and has_asst):
            dropped_empty += 1
            continue
        h = _record_content_hash(msgs)
        if h in seen_hashes:
            dedup_removed += 1
            continue
        seen_hashes.add(h)
        cleaned.append({**ep, "group_id": str(ep.get("group_id") or ep.get("id") or h), "content_hash": h})
    return cleaned, dropped_empty, dedup_removed


def _percentile(values: list[int], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((len(ordered) - 1) * q))))
    return float(ordered[idx])


def _summarize_split(records: list[dict[str, Any]]) -> dict[str, Any]:
    sources: dict[str, int] = {}
    turns: list[int] = []
    chars: list[int] = []
    for rec in records:
        src = str(rec.get("source", "unknown"))
        sources[src] = sources.get(src, 0) + 1
        msgs = rec.get("messages") or []
        turns.append(len(msgs))
        chars.append(sum(len(str(m.get("content", ""))) for m in msgs))
    return {
        "count": len(records),
        "sources": sources,
        "turns_p50": _percentile(turns, 0.50),
        "turns_p95": _percentile(turns, 0.95),
        "chars_p50": _percentile(chars, 0.50),
        "chars_p95": _percentile(chars, 0.95),
    }


def prepare_sft_dataset(
    project_root: Path | None = None,
    *,
    hf_samples: int = 800,
    antigravity_repeat: int = 12,
    val_ratio: float = 0.1,
    seed: int = 1337,
) -> dict[str, Any]:
    """Build train.jsonl, val.jsonl, and meta.json under data/sft/ with strict zero group leakage."""
    root = project_root or PROJECT_ROOT
    sft_dir = root / "data" / "sft"
    sft_dir.mkdir(parents=True, exist_ok=True)

    seen_hashes: set[str] = set()
    curated_raw = build_antigravity_episodes()
    curated_clean, cur_dropped, cur_dedup = _validate_and_dedup(curated_raw, seen_hashes)
    hf_raw = fetch_hf_instruct_conversations(hf_samples, seed=seed)
    hf_clean, hf_dropped, hf_dedup = _validate_and_dedup(hf_raw, seen_hashes)

    rng = random.Random(seed)
    rng.shuffle(curated_clean)
    rng.shuffle(hf_clean)

    # Split unique base episodes/records BEFORE repeating training examples so validation stays strictly unseen
    n_val_curated = max(2, min(len(curated_clean) - 1, int(round(len(curated_clean) * val_ratio)))) if len(curated_clean) > 2 else 0
    val_curated = curated_clean[:n_val_curated]
    train_curated = curated_clean[n_val_curated:]

    n_val_hf = int(round(len(hf_clean) * val_ratio)) if hf_clean else 0
    val_hf = hf_clean[:n_val_hf]
    train_hf = hf_clean[n_val_hf:]

    train_records: list[dict[str, Any]] = []
    repeat_n = max(1, antigravity_repeat)
    for rep in range(repeat_n):
        for idx, ep in enumerate(train_curated):
            train_records.append({**ep, "id": f"{ep['id']}_r{rep}_{idx}"})
    train_records.extend(train_hf)
    val_records: list[dict[str, Any]] = [*val_curated, *val_hf]

    rng.shuffle(train_records)
    rng.shuffle(val_records)

    train_groups = {str(r.get("group_id") or r.get("content_hash")) for r in train_records}
    val_groups = {str(r.get("group_id") or r.get("content_hash")) for r in val_records}
    group_leakage_count = len(train_groups & val_groups)

    train_path = sft_dir / "train.jsonl"
    val_path = sft_dir / "val.jsonl"
    train_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in train_records) + "\n", encoding="utf-8")
    val_path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in val_records) + "\n", encoding="utf-8")

    meta = {
        "total_examples": len(train_records) + len(val_records),
        "train_examples": len(train_records),
        "val_examples": len(val_records),
        "curated_unique_episodes": len(curated_clean),
        "curated_train_episodes": len(train_curated),
        "curated_val_episodes": len(val_curated),
        "curated_repeated": len(train_curated) * repeat_n,
        "hf_examples": len(hf_clean),
        "seed": seed,
        "data_quality": {
            "dropped_empty": cur_dropped + hf_dropped,
            "dedup_removed": cur_dedup + hf_dedup,
            "group_leakage_count": group_leakage_count,
            "group_split_verified": group_leakage_count == 0,
            "train_stats": _summarize_split(train_records),
            "val_stats": _summarize_split(val_records),
        },
    }
    (sft_dir / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(
        f"[prepare_sft] Saved train={len(train_records)}, val={len(val_records)} "
        f"(curated_train={len(train_curated)}x{repeat_n}, curated_val={len(val_curated)}, hf={len(hf_clean)}, leakage={group_leakage_count}) -> {sft_dir}"
    )
    return meta


def main() -> int:
    p = argparse.ArgumentParser(description="Build ChatGPT + Antigravity multi-turn SFT dataset.")
    p.add_argument("--hf-samples", type=int, default=800)
    p.add_argument("--antigravity-repeat", type=int, default=12)
    p.add_argument("--val-ratio", type=float, default=0.1)
    p.add_argument("--seed", type=int, default=1337)
    args = p.parse_args()
    prepare_sft_dataset(
        PROJECT_ROOT,
        hf_samples=args.hf_samples,
        antigravity_repeat=args.antigravity_repeat,
        val_ratio=args.val_ratio,
        seed=args.seed,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
