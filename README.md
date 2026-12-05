# FORGEMIND — Agentic Engineering Workspace & Hybrid Intelligence Stack

## Project Structure

```text
FORGEMIND/
├── src/                        # React + TypeScript + Vite + Monaco IDE frontend
│   ├── components/
│   │   ├── common/             # ErrorBoundary, FileTypeIcon, StatusBadges
│   │   ├── layout/             # TopCommandBar, LeftNavSidebar, StatusBar, CommandPalette
│   │   ├── sections/           # ProjectHome, LivePreview, DomainHub, Security, Settings
│   │   └── workbench/          # MonacoEditorPanel, ProjectExplorerPanel, AssistantPanel, OpenAIConnectionCard, TerminalPanel
│   ├── services/               # Electron IPC bridge & FastAPI engineClient
│   ├── styles/                 # Tailwind CSS globals
│   ├── types/                  # Shared TypeScript interfaces
│   └── utils/                  # Language & symbol parsers
├── electron/                   # Desktop shell, IPC preload, workspace, LSP, extensions & Gemini bridge
├── backend/                    # FastAPI + LangGraph Agent Runtime & Provider Gateway
│   ├── forgemind_engine/
│   │   ├── agents/             # CodingHarness, ToolRouter, MultiAgentOrchestrator, Gateway
│   │   ├── providers/          # RAM-only OpenAIProvider, OllamaProvider, RamCredentialManager
│   │   ├── security/           # RBAC, path sandbox, secret redaction, cancellation
│   │   ├── domains/            # Domain pack manager
│   │   ├── graph/              # Project intelligence dependency graph
│   │   ├── memory/             # Experience memory
│   │   ├── research/           # Research studio
│   │   └── truth/              # Objective command & verification Truth Engine
│   ├── sql/                    # PostgreSQL / SQLite runtime schemas (001, 002)
│   └── tests/                  # Pytest unit & end-to-end integration suites
├── forgemind/                  # Hybrid stack orchestrator, router & local instruct providers
├── lm-from-scratch/            # Custom GPT architecture, pretraining, SFT & LoRA fine-tuning
├── tests/                      # Vitest Electron service suites + hybrid stack tests
├── docs/                       # Architecture & provider setup documentation
├── .vscode/                    # Editor exclusions & folder-first sorting rules
├── .editorconfig               # Cross-editor LF / indentation rules
└── .prettierrc                 # Frontend formatting configuration
```

## Quick Commands

- Frontend build: `npm run build`
- Electron tests: `npm test`
- Backend tests: `backend\.venv\Scripts\pytest.exe backend/tests -v`
- Start dev services: `npm run engine` + `npm run dev`
