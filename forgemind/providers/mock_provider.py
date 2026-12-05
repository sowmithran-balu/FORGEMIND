"""Deterministic MockProvider for offline orchestrator, critic, and router testing."""

from __future__ import annotations

import json
import time
from typing import Any, Callable

from .base import LLMProvider, ProviderResponse


class MockProvider(LLMProvider):
    """Configurable deterministic provider that supports scripted responses and error simulation."""

    name = "mock"

    def __init__(
        self,
        responder: Callable[[list[dict[str, str]], dict[str, Any]], str] | None = None,
        scripted: list[str | Exception] | None = None,
        model: str = "mock-1",
    ) -> None:
        self._responder = responder
        self._scripted = list(scripted) if scripted else []
        self.model = model
        self.calls: list[dict[str, Any]] = []

    def generate(
        self,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]] | None = None,
        **opts: Any,
    ) -> ProviderResponse:
        t0 = time.perf_counter()
        self.calls.append({"messages": messages, "tools": tools, "opts": opts})

        if self._scripted:
            item = self._scripted.pop(0)
            if isinstance(item, Exception):
                raise item
            text = item
        elif self._responder is not None:
            text = self._responder(messages, opts)
        else:
            last = messages[-1]["content"] if messages else ""
            if "Critic" in str(opts.get("role", "")) or "independent critic" in str(messages[0].get("content", "")).lower():
                text = json.dumps({"approved": True, "issues": [], "counterexamples": [], "reason": "Looks solid."})
            elif "Planner" in str(opts.get("role", "")) or "execution plan" in str(messages[0].get("content", "")).lower():
                text = json.dumps({"steps": [{"step_id": "s1", "description": last[:80], "acceptance_criteria": ["pytest passes"]}]})
            else:
                text = json.dumps({"summary": "No-op proposal", "files": {}, "diff": ""})

        return ProviderResponse(
            content=text,
            provider=self.name,
            model=str(opts.get("model") or self.model),
            input_tokens=sum(len(m.get("content", "")) // 4 for m in messages),
            output_tokens=max(1, len(text) // 4),
            latency_ms=(time.perf_counter() - t0) * 1000.0,
        )
