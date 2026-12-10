"""ModelRouter for task-based routing, cost/latency preference, and automatic fallback."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml  # type: ignore[import-untyped]

from .providers import (
    GeminiProvider,
    LLMProvider,
    LocalGPTProvider,
    LocalInstructProvider,
    MockProvider,
    ProviderResponse,
)


class ModelRouter:
    """Routes tasks (planning, codegen, review, docs) to configured LLMProviders with fallback."""

    def __init__(
        self,
        providers: dict[str, LLMProvider],
        routing: dict[str, dict[str, Any]],
    ) -> None:
        self.providers = providers
        self.routing = routing

    @classmethod
    def from_yaml(cls, config_path: str | Path | None = None) -> "ModelRouter":
        path = Path(config_path) if config_path else Path(__file__).with_name("config.yaml")
        raw = (yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None) or {}
        if not isinstance(raw, dict):
            raw = {}
        raw_providers = raw.get("providers") or {}
        raw_routing = raw.get("routing") or {}
        providers_cfg: dict[str, dict[str, Any]] = raw_providers if isinstance(raw_providers, dict) else {}
        routing_cfg: dict[str, dict[str, Any]] = {
            str(k): dict(v) for k, v in raw_routing.items() if isinstance(v, dict)
        } if isinstance(raw_routing, dict) else {}

        instances: dict[str, LLMProvider] = {}
        for name, cfg in providers_cfg.items():
            if not isinstance(cfg, dict):
                cfg = {}
            ptype = cfg.get("type", name)
            if ptype == "gemini":
                instances[name] = GeminiProvider(
                    model=str(cfg.get("model", "gemini-3-flash-preview")),
                    api_key_env=str(cfg.get("api_key_env", "GEMINI_API_KEY")),
                )
                planner_model = cfg.get("planner_model")
                if planner_model and isinstance(routing_cfg.get("planning"), dict):
                    planning_rule = routing_cfg["planning"]
                    if planning_rule.get("primary") == name and "model_override" not in planning_rule:
                        planning_rule["model_override"] = str(planner_model)
            elif ptype == "local_gpt":
                instances[name] = LocalGPTProvider(
                    checkpoint_path=str(cfg.get("checkpoint_path", "lm-from-scratch/models/checkpoints/latest.pt"))
                )
            elif ptype == "local_instruct":
                instances[name] = LocalInstructProvider(
                    base_model=str(cfg.get("base_model", "Qwen/Qwen2.5-Coder-0.5B-Instruct")),
                    adapter_dir=str(cfg.get("adapter_dir", "lm-from-scratch/models/lora_antigravity")),
                )
            elif ptype == "mock":
                instances[name] = MockProvider()
        if "mock" not in instances:
            instances["mock"] = MockProvider()
        return cls(instances, routing_cfg)

    def candidate_chain(self, task_type: str) -> list[tuple[str, dict[str, Any]]]:
        rule = self.routing.get(task_type) or {}
        order: list[str] = []
        primary = rule.get("primary")
        if primary:
            order.append(primary)
        for fb in rule.get("fallback", []):
            if fb not in order:
                order.append(fb)
        if not order:
            order = list(self.providers.keys())
        return [(name, rule) for name in order if name in self.providers]

    def route(
        self,
        task_type: str,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]] | None = None,
        **opts: Any,
    ) -> ProviderResponse:
        errors: list[str] = []
        chain = self.candidate_chain(task_type)
        for name, rule in chain:
            provider = self.providers[name]
            call_opts = dict(opts)
            if "model_override" in rule and "model" not in call_opts and name == rule.get("primary"):
                call_opts["model"] = rule["model_override"]
            if "preference" in rule and "preference" not in call_opts:
                call_opts["preference"] = rule["preference"]
            try:
                return provider.generate(messages, tools=tools, **call_opts)
            except Exception as exc:
                errors.append(f"{name}: {exc}")
                continue
        raise RuntimeError(f"All providers failed for task '{task_type}': {'; '.join(errors)}")
