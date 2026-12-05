"""Base provider protocol and response model."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any

from pydantic import BaseModel, Field


class ProviderResponse(BaseModel):
    content: str
    provider: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    raw_tool_calls: list[dict[str, Any]] = Field(default_factory=list)


class LLMProvider(ABC):
    """Model-agnostic inference provider interface."""

    name: str = "base"

    @abstractmethod
    def generate(
        self,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]] | None = None,
        **opts: Any,
    ) -> ProviderResponse:
        """Generate a completion from structured chat messages."""
