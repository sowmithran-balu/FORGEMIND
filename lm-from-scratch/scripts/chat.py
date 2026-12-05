"""Interactive ChatGPT-style + Antigravity tool-calling CLI over local LoRA or ForgemindGPT checkpoints."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

import torch

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from models.forgemind_gpt import load_checkpoint
from scripts.prepare_sft import ANTIGRAVITY_SYSTEM_PROMPT

TOOL_CALL_RE = re.compile(
    r"(?:<tool_call>|```tool_call)\s*(\{.*?\})\s*(?:</tool_call>|```)",
    re.DOTALL,
)


def parse_tool_calls(text: str) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    for raw in TOOL_CALL_RE.findall(text):
        try:
            obj = json.loads(raw)
            if isinstance(obj, dict) and "name" in obj:
                calls.append({"name": str(obj["name"]), "arguments": obj.get("arguments", {})})
        except json.JSONDecodeError:
            continue
    return calls


def execute_workspace_tool(
    name: str,
    arguments: dict[str, Any],
    workspace: Path,
    *,
    confirm_write: bool = True,
) -> str:
    """Safely execute a workspace-scoped tool call requested by the local model."""
    ws_root = workspace.resolve()

    def _safe_path(rel: str) -> Path:
        target = (ws_root / rel).resolve()
        target.relative_to(ws_root)
        return target

    try:
        if name == "read_file":
            p = _safe_path(str(arguments.get("path", "")))
            if not p.exists():
                return f"ERROR: File not found: {p}"
            lines = p.read_text(encoding="utf-8", errors="ignore").splitlines()
            start = max(1, int(arguments.get("start_line", 1)))
            end = min(len(lines), int(arguments.get("end_line", start + 80)))
            return "\n".join(f"{i}: {lines[i - 1]}" for i in range(start, end + 1))

        if name == "list_dir":
            rel = str(arguments.get("path", "."))
            p = _safe_path(rel)
            if not p.is_dir():
                return f"ERROR: Not a directory: {p}"
            entries = sorted(e.name + ("/" if e.is_dir() else "") for e in p.iterdir())[:60]
            return "\n".join(entries)

        if name in ("edit_file", "write_file", "run_command"):
            if confirm_write:
                try:
                    ans = input(f"[Antigravity confirm] Allow `{name}` with {arguments}? [y/N]: ").strip().lower()
                except EOFError:
                    ans = ""
                if ans not in ("y", "yes"):
                    return "BLOCKED: User declined execution."

            if name == "write_file":
                p = _safe_path(str(arguments.get("path", "")))
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(str(arguments.get("content", "")), encoding="utf-8")
                return f"Wrote {p.relative_to(ws_root)} cleanly."

            if name == "edit_file":
                p = _safe_path(str(arguments.get("path", "")))
                text = p.read_text(encoding="utf-8")
                target = str(arguments.get("target", ""))
                replacement = str(arguments.get("replacement", ""))
                if target not in text:
                    return f"ERROR: Target text not found in {p.relative_to(ws_root)}"
                p.write_text(text.replace(target, replacement, 1), encoding="utf-8")
                return f"Edited {p.relative_to(ws_root)} cleanly."

            if name == "run_command":
                cmd = str(arguments.get("command", "")).strip()
                proc = subprocess.run(cmd, cwd=ws_root, shell=True, capture_output=True, text=True, timeout=60)
                out = (proc.stdout + "\n" + proc.stderr).strip()
                return f"[exit {proc.returncode}]\n{out[:2000]}"

        return f"ERROR: Unsupported tool '{name}'"
    except Exception as exc:
        return f"ERROR: {exc}"


class LocalChatEngine:
    """Unified multi-turn generator over either Qwen LoRA adapter or ForgemindGPT SFT checkpoint."""

    def __init__(self, backend: str = "lora", project_root: Path | None = None) -> None:
        self.root = project_root or PROJECT_ROOT
        self.backend = backend
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.model: Any = None
        self.tok: Any = None
        self._load()

    def _load(self) -> None:
        from transformers import AutoModelForCausalLM, AutoTokenizer

        if self.backend == "lora":
            from peft import PeftModel

            adapter_dir = self.root / "models" / "lora_antigravity"
            base_name = "Qwen/Qwen2.5-Coder-0.5B-Instruct"
            try:
                self.tok = AutoTokenizer.from_pretrained(str(adapter_dir) if adapter_dir.exists() else base_name, local_files_only=True)
            except Exception:
                self.tok = AutoTokenizer.from_pretrained(base_name)
            try:
                base = AutoModelForCausalLM.from_pretrained(
                    base_name,
                    dtype=torch.bfloat16 if self.device.type == "cuda" else torch.float32,
                    local_files_only=True,
                )
            except Exception:
                base = AutoModelForCausalLM.from_pretrained(
                    base_name,
                    dtype=torch.bfloat16 if self.device.type == "cuda" else torch.float32,
                )
            if adapter_dir.exists():
                self.model = PeftModel.from_pretrained(base, str(adapter_dir)).to(self.device)
            else:
                self.model = base.to(self.device)
            self.model.eval()
        else:
            ckpt = self.root / "models" / "checkpoints" / "chat_sft_best.pt"
            if not ckpt.exists():
                ckpt = self.root / "models" / "checkpoints" / "best.pt"
            try:
                self.tok = AutoTokenizer.from_pretrained("gpt2", local_files_only=True)
            except Exception:
                self.tok = AutoTokenizer.from_pretrained("gpt2")
            self.model = load_checkpoint(ckpt, map_location=self.device)
            self.model.eval()

    @torch.no_grad()
    def reply(self, messages: list[dict[str, str]], max_new_tokens: int = 220, temperature: float = 0.4) -> str:
        if self.backend == "lora":
            prompt_ids = self.tok.apply_chat_template(messages, tokenize=True, add_generation_prompt=True)
            ids_list = list(prompt_ids["input_ids"]) if hasattr(prompt_ids, "get") else list(prompt_ids)
            inp = torch.tensor([ids_list[-1024:]], dtype=torch.long, device=self.device)
            out = self.model.generate(
                input_ids=inp,
                max_new_tokens=max_new_tokens,
                do_sample=temperature > 0,
                temperature=max(0.05, temperature),
                top_p=0.9,
                pad_token_id=self.tok.eos_token_id,
            )
            gen_ids = out[0][inp.shape[1] :].tolist()
            return str(self.tok.decode(gen_ids, skip_special_tokens=True)).strip()

        text_prompt = "".join(f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>\n" for m in messages)
        text_prompt += "<|im_start|>assistant\n"
        ids = self.tok.encode(text_prompt, add_special_tokens=False)
        idx = torch.tensor([ids[-self.model.cfg.block_size :]], dtype=torch.long, device=self.device)
        out = self.model.generate(idx, max_new_tokens=min(max_new_tokens, 120), temperature=max(0.1, temperature), top_k=40)
        decoded = self.tok.decode(out[0][idx.shape[1] :].tolist())
        return decoded.split("<|im_end|>")[0].strip()


def run_turn_with_tools(
    engine: LocalChatEngine,
    messages: list[dict[str, str]],
    *,
    workspace: Path,
    enable_tools: bool = False,
    max_tool_hops: int = 4,
    confirm_write: bool = True,
) -> str:
    for _ in range(max_tool_hops):
        reply_text = engine.reply(messages)
        messages.append({"role": "assistant", "content": reply_text})
        calls = parse_tool_calls(reply_text) if enable_tools else []
        if not calls:
            return reply_text
        results = []
        for call in calls:
            res = execute_workspace_tool(call["name"], call["arguments"], workspace, confirm_write=confirm_write)
            results.append(f"[{call['name']}]\n{res}")
        messages.append({"role": "tool", "content": "\n\n".join(results)})
    return messages[-1]["content"]


def main() -> int:
    p = argparse.ArgumentParser(description="Interactive ChatGPT + Antigravity CLI on FORGEMIND local models.")
    p.add_argument("--backend", default="lora", choices=["lora", "gpt42m"])
    p.add_argument("--workspace", default=str(PROJECT_ROOT.parent))
    p.add_argument("--tools", action="store_true", help="Enable Antigravity workspace tool calls.")
    p.add_argument("--yes", action="store_true", help="Auto-approve tool execution without interactive prompt.")
    p.add_argument("--prompt", default=None, help="Run single prompt non-interactively.")
    args = p.parse_args()

    engine = LocalChatEngine(backend=args.backend, project_root=PROJECT_ROOT)
    ws = Path(args.workspace)
    messages: list[dict[str, str]] = [{"role": "system", "content": ANTIGRAVITY_SYSTEM_PROMPT}]

    if args.prompt:
        messages.append({"role": "user", "content": args.prompt})
        print(
            run_turn_with_tools(
                engine,
                messages,
                workspace=ws,
                enable_tools=args.tools,
                confirm_write=not args.yes,
            )
        )
        return 0

    print(f"FORGEMIND Local Chat ({args.backend} on {engine.device}) — type /clear, /exit, or ask anything.")
    while True:
        try:
            user_in = input("\nYou > ").strip()
        except EOFError:
            break
        if not user_in:
            continue
        if user_in == "/exit":
            break
        if user_in == "/clear":
            messages = [{"role": "system", "content": ANTIGRAVITY_SYSTEM_PROMPT}]
            print("(conversation cleared)")
            continue
        messages.append({"role": "user", "content": user_in})
        reply = run_turn_with_tools(
            engine,
            messages,
            workspace=ws,
            enable_tools=args.tools,
            confirm_write=not args.yes,
        )
        print(f"\nFORGEMIND > {reply}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
