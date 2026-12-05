"""Pydantic schemas for FORGEMIND RAM-only OpenAI & ModelProvider integration."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field, SecretStr


class ChatMessageInput(BaseModel):
    role: Literal["system", "user", "assistant"] = "user"
    content: str = Field(min_length=1, max_length=120000)


class OpenAIConnectRequest(BaseModel):
    api_key: SecretStr = Field(description="OpenAI API key held strictly in RAM")
    attempt_id: str | None = Field(default=None, max_length=80)
    idle_ttl_seconds: int = Field(default=1800, ge=30, le=86400)


class OpenAICancelRequest(BaseModel):
    attempt_id: str | None = Field(default=None, max_length=80)


class OpenAIChatRequest(BaseModel):
    messages: list[ChatMessageInput] = Field(min_length=1)
    system_prompt: str | None = None
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    max_output_tokens: int = Field(default=1200, ge=1, le=16384)


class ProviderConnectionStatus(BaseModel):
    provider: str = "openai"
    model: str = "gpt-4o-mini"
    provider_type: str = "Cloud AI"
    connected: bool = False
    status: Literal["Disconnected", "Connecting", "Connected"] = "Disconnected"
    credential_storage: str = "Python backend RAM only"
    model_available: bool = False
    session_id: str | None = None
    expires_at: str | None = None
    idle_ttl_seconds: int = 1800
    error: str | None = None


class OpenAIConnectResponse(ProviderConnectionStatus):
    session_token: str | None = None


class OpenAIDisconnectResponse(BaseModel):
    disconnected: bool
    status: str = "Disconnected"
    credential_storage: str = "Python backend RAM only (cleared)"
    error: str | None = None


class ModelProviderInfo(BaseModel):
    provider: str
    model: str
    provider_type: str
    connected: bool
    supports_streaming: bool = True
    supports_responses_api: bool = False
    credential_storage: str
    details: dict[str, Any] = Field(default_factory=dict)
