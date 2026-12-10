# FORGEMIND Explorer & Agentic Editing Architecture

> Phase 0 Audit & Design Specification bridging `FileSystemProvider`, `ProjectExplorerPanel`, `MonacoEditorPanel` / `EditorService`, `AgentPanel`, `App.tsx`, Electron IPC services, and the `/agent-engine` command-to-code pipeline.

---

## 1. Current State Dataflow Audit (As-Built)

Today, state is split across React component hooks in `App.tsx`, local state inside panels, and one-off IPC requests:

1. **Disk & Watcher (`electron/main.cjs`, `workspaceService.cjs`, `pathValidator.cjs`, `electronFs.ts`)**
   - `chokidar` batches `add`, `change`, `unlink`, `addDir`, `unlinkDir` every `180 ms` (`fs:changed` + `workspace:fileChanged`).
   - `App.tsx` handles `fs:changed` by triggering a full `refreshWorkspace(workspacePath)` on structural events and silently reloading clean open tabs on `'change'` (flagging dirty tabs in `externalConflictPaths`).
   - All Electron FS writes pass through `pathValidator.resolveValidatedPath` and `validateEntryName`.

2. **Explorer (`src/components/workbench/ProjectExplorerPanel.tsx`)**
   - Receives `tree`, `gitStatus`, `activeFilePath`, and `expandedDirs` (component-local state).
   - Supports lazy single-level loading (`node.loaded === false` -> `onLoadDirChildren` -> `fsProvider.readDir`), drag/drop, CRUD, `extractDocumentSymbols` outline, and `runStreamingWorkspaceSearch`.
   - Has only two modes: `'files' | 'search'`. No pending agent change badges, no ancestor folder rollups, no `'files-changed'` review queue, and no virtualization/keyboard arrow tree navigation.

3. **Editor (`src/components/workbench/MonacoEditorPanel.tsx`, `src/core/services/EditorService.ts`, `electron/gitDiffUtils.cjs`)**
   - Manages open `EditorTab[]` in `App.tsx` (`tabs`, `activeTabPath`). No `isPreview` flag; single click always opens a full tab.
   - `gitHunks` (`parseUnifiedDiffHunks` / `computeBufferDiffHunks`) renders left margin/overview decorations for git changes vs HEAD, while agent diffs render in a separate synthetic tab (`ai-diff:<relativePath>`) using `<DiffEditor>`.
   - `Ctrl+I` (`handleRunInlineCommand`) currently posts to Python `engineClient.ideInlineCommand` and writes directly into the Monaco model via `editor.executeEdits` rather than streaming into a staged pending hunk overlay via `geminiService`.
   - Ghost text (`registerInlineCompletionsProvider`) calls `engineClient.ideAutocomplete` on every keystroke without debounce or `AbortController` request cancellation.

4. **Agent Chat & Swarm (`src/components/workbench/AgentPanel.tsx`, `electron/geminiService.cjs`, `electron/preload.cjs`)**
   - `AgentPanel` triggers `@` mention suggestions only when `input.endsWith('@')`, attaching plain `mentionedFiles: string[]`.
   - `window.agent` IPC channels expose `onChunk`, `onStep`, `onPhase`, `onSwarm`, `onScreenshot`, `onProposedEdit`, `onApproval`, `onDone`, `onError`.
   - `electron/geminiService.cjs` (81 lines) is currently a single non-streaming HTTP `generateContent` call with unused `pendingApprovals` map and no tool-calling loop.

---

## 2. Missing Target Capabilities

| Area | Current Gap | Target Addition |
| --- | --- | --- |
| **Store** | Fragmented `tabs`, `tree`, `ai-diff:` tabs in `App.tsx` / `AgentPanel` | Unified `WorkspaceChangesStore` (`useSyncExternalStore` + selectors) |
| **Tabs** | Every click creates a persistent tab | `EditorTab.isPreview`: single-click preview (italic, replaced), dblclick/edit pins |
| **Explorer** | Only `'files' \| 'search'`; git badges only; full tree refresh on FS change | `'files-changed'` mode, agent badges (`A/M/D`, `+N/-M`), folder rollup dots, debounced incremental refresh, `.agents/` indicator, keyboard nav, virtualized tree |
| **Chat** | Separate `ai-diff:` popup tabs; trailing `@` files only | Review bar above input, clickable turn file pills, rich `@` picker (files/folders/tabs/symbols/terminals) + typed `AgentContextAttachment[]`, live tool action log & plan checklist |
| **Editor** | Direct mutation on `Ctrl+I`; no inline pending hunks or hunk lenses | `createDecorationsCollection` green adds + `changeViewZones` red deletes, `Accept \| Reject Hunk` CodeLenses, `Ctrl+I` Gemini IPC stream into overlay, `"Fix with Agent"` CodeAction + diagnostics re-run, debounced abortable ghost text |
| **Swarm** | No isolation boundary between explorer & writer workers | Read-only Explorer workers (paths/ranges/symbols only); isolated temp/worktree writers (`gitDiffUtils` 3-way merge & conflict queue) |
| **Command-to-Code** | No `/agent-engine/tools`, `/agent-engine/prompts/system.md`, or extension scaffolder | Real sandboxed tool executor, Gemini function-calling orchestrator, approval gate, secret redactor, JSON audit log, checkpoint undo, extension scaffolder |
| **Commands** | Missing `Ctrl+Shift+B`, hunk nav, agent accept/reject bindings | Registered in `registerIdeCommands.ts`, palette-visible, rebindable |

---

## 3. Unified System Architecture & Dataflow

```text
+-----------------------+        +---------------------------+        +---------------------------+
|  Agent / Swarm / User |        |   Electron Main Process   |        |  WorkspaceChangesStore    |
|  (Chat, Ctrl+I, Edit) |------->|  - pathValidator.cjs      |------->|  - tree + expandedDirs    |
+-----------------------+  IPC   |  - geminiService.cjs      | events |  - gitChangeMap           |
                                 |  - /agent-engine/tools    |        |  - pendingChanges Map     |
                                 |  - chokidar (180ms batch) |        |  - tabs (isPreview/pinned)|
                                 +---------------------------+        |  - undo/checkpoint stacks |
                                                                      +-------------+-------------+
                                                                                    |
                    +-------------------------------+-------------------------------+
                    |                               |                               |
                    v                               v                               v
      +---------------------------+   +---------------------------+   +---------------------------+
      |   ProjectExplorerPanel    |   |     MonacoEditorPanel     |   |        AgentPanel         |
      | - Lazy hydration & virtual|   | - Decorated green adds    |   | - Review Bar (N files)    |
      | - Rollup dots + +/- badge |   | - Red removed view-zones  |   | - Clickable +/- pills     |
      | - Files / Search / Changed|   | - Hunk CodeLenses         |   | - Live tool & plan log    |
      | - .agents/ pack indicator |   | - Ctrl+I overlay stream   |   | - Typed @ context picker  |
      +---------------------------+   +---------------------------+   +---------------------------+
```

---

## 4. Target TypeScript Interfaces (`src/types/forgemind.ts`)

```ts
export type PendingChangeStatus = 'added' | 'modified' | 'deleted';
export type HunkReviewState = 'pending' | 'accepted' | 'rejected';

export interface PendingHunk {
  id: string;
  startLine: number;
  endLine: number;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  originalText: string;
  modifiedText: string;
  added: number;
  removed: number;
  state: HunkReviewState;
}

export interface PendingAgentChange {
  path: string;
  relativePath: string;
  status: PendingChangeStatus;
  originalContent: string;
  proposedContent: string;
  baseMtimeMs?: number;
  hunks: PendingHunk[];
  turnId: string;
  workerName?: string;
  timestamp: number;
  hasConflict?: boolean;
  conflictMessage?: string;
}

export interface FolderPendingRollup {
  dirPath: string;
  relativePath: string;
  pendingCount: number;
  addedCount: number;
  modifiedCount: number;
  deletedCount: number;
  totalAddedLines: number;
  totalRemovedLines: number;
}

export interface AgentContextAttachment {
  id: string;
  kind: 'file' | 'folder' | 'tab' | 'symbol' | 'terminal';
  label: string;
  path?: string;
  relativePath?: string;
  lineStart?: number;
  lineEnd?: number;
  symbolKind?: string;
  terminalId?: string;
}

export interface EditorTabExtension {
  isPreview?: boolean;
}
```

---

## 5. `WorkspaceChangesStore` Shape & Operations

Implemented via the project's `useSyncExternalStore` external store pattern (`src/core/stores/WorkspaceChangesStore.ts`) with memoized selectors (`folderRollup` keyed by `tree` + `pendingChanges`):

```ts
export interface WorkspaceChangesState {
  workspacePath: string;
  tree: FileNode[];
  expandedDirs: Record<string, boolean>;
  gitChangeMap: Map<string, string>;
  pendingChanges: Map<string, PendingAgentChange>;
  tabs: EditorTab[];
  activeTabPath: string | null;
  undoStack: StoreCheckpointAction[];
  redoStack: StoreCheckpointAction[];
}
```

### Core Actions
- `openFileTab(file, opts: { preview: boolean; line?: number; column?: number })` — reuses active preview slot on single click; double click, buffer edit, or explicit open sets `isPreview = false`.
- `stageAgentEdit(input: { path; relativePath; status; originalContent; proposedContent; turnId; workerName?; baseMtimeMs? })` — computes structured hunks via buffer diffing (`computeHunksFromText`), marks `hasConflict = true` if user edited an already-open dirty buffer or disk `mtimeMs` diverged since read.
- `acceptHunk(relativePath, hunkId)` / `rejectHunk(relativePath, hunkId)` — computes materialized file content from resolved + remaining hunks, records reversible inverse snapshot in `undoStack`, persists via `FileSystemProvider.writeFile` (validated by `pathValidator`), refreshes markers & git status.
- `acceptFile(relativePath)` / `rejectFile(relativePath)` — writes `proposedContent` (or deletes on `'added'` reject) / restores `originalContent`, records undo entry.
- `acceptAll()` / `rejectAll()` — transactional batch resolve across all `pendingChanges` with checkpoint snapshot.
- `undoLastReviewAction()` / `redoLastReviewAction()` — restores pre-accept/reject `pendingChanges` entry and disk/buffer content through `writeFile`.
- `applyWatchEvents(events: FsWatchEvent[])` — debounced incremental directory hydration and active-tab conflict detection.

---

## 6. Agent Event & IPC Contract (`preload.cjs` & `main.cjs`)

| Channel | Direction | Payload | Purpose |
| --- | --- | --- | --- |
| `agent:sendCommand` | Renderer → Main | `{ id, prompt, mode, model, workspaceRoot, attachments, autoApply }` | Launches tool-calling loop with secret redaction |
| `agent:inlineEdit` | Renderer → Main | `{ id, filePath, selectionRange, surroundingContext, prompt }` | Streams Gemini replacement chunks for `Ctrl+I` overlay |
| `agent:toolEvent` | Main → Renderer | `{ runId, callId, tool, args, status, result?, durationMs }` | Live tool action log inside `AgentPanel` |
| `agent:proposedEdit` | Main → Renderer | `{ runId, turnId, workerName?, path, relativePath, status, originalContent, proposedContent }` | Feeds `WorkspaceChangesStore.stageAgentEdit` |
| `agent:approval` | Main → Renderer | `{ id, approvalId, kind, summary, command?, targetPath? }` | Risky command/delete/global-install approval gate |
| `agent:resolveApproval` | Renderer → Main | `{ approvalId, approved }` | Resumes or denies paused tool call |
| `agent:swarm` | Main → Renderer | `{ id, worker, role: 'explorer'\|'writer', status, files? }` | Updates `swarmBoard` + coordinates isolated writer merges |
| `agent:undoRun` | Renderer → Main | `{ runId, workspaceRoot }` | Restores workspace files to pre-run checkpoint |
| `extensions:scaffold` | Renderer → Main | `{ workspaceRoot, template, name, description }` | Generates, builds, and loads new extension into host |

---

## 7. Agent Engine Tool Interfaces (`/agent-engine/tools`)

Every tool exports a strict JSON schema, Zod/runtime argument validator, `pathValidator.cjs` containment check (zero `..` traversal or symlink escape), timeout (`default 30s`), and structured `{ ok, data?, error?, truncated? }` output:

1. `list_dir({ dirPath, maxDepth? })` -> `{ entries: Array<{ name, relativePath, type }> }`
2. `read_file({ filePath, startLine?, endLine? })` -> `{ relativePath, content, totalLines, mtimeMs }`
3. `search({ query, dirPath?, isRegex?, includeGlob?, maxResults? })` -> `{ matches: Array<{ relativePath, line, preview }> }`
4. `create_file({ filePath, content, overwrite? })` -> stages `'added'` `PendingAgentChange` (or writes through `writeFile` if `autoApply: true` after validation)
5. `edit_file({ filePath, edits: Array<{ target, replacement }> })` -> deterministic exact-target patch; stages `'modified'` `PendingAgentChange` with hunk computation
6. `move_path({ sourcePath, destPath })` -> validated move within granted roots (approval-gated when overwriting)
7. `delete_path({ targetPath, useTrash? })` -> **always requires user approval**; stages `'deleted'` change or trashes with pre-run checkpoint
8. `create_dir({ dirPath })` -> creates nested directories safely inside workspace root
9. `run_command({ command, cwd?, timeoutMs? })` -> executes via `terminalManager`, enforces allowlist/denylist, streams live stdout/stderr chunks, supports `AbortSignal` cancellation; gated if command matches risky patterns (e.g., global installs, `rm`, force flags)
10. `install_package({ packages, dev?, global?, cwd? })` -> auto-detects `pnpm-lock.yaml` / `yarn.lock` / `package-lock.json` / `requirements.txt` / `pyproject.toml`; **pauses for approval on `global: true`**
11. `get_diagnostics({ filePath? })` -> returns current TypeScript/Python `DiagnosticItem[]`
12. `git_status({})` / `git_diff({ filePath? })` / `git_commit({ message, files? })` -> read-only status/diff and explicit user-approved commit
13. `scaffold_extension({ template: 'command'|'sidebar'|'language'|'theme', name, displayName, description })` -> writes manifest, TypeScript entry, build config under `.forgemind/extensions/<name>`, compiles, and activates in extension host

---

## 8. Safety, Prompting & Checkpoint Guarantees

- **System Prompt**: Loaded dynamically from `/agent-engine/prompts/system.md` by `/agent-engine/orchestrator`.
- **Secret Redaction**: Pre-outbound filter strips `GEMINI_API_KEY`, `OPENAI_API_KEY`, `.env` key-value pairs, `sk-*` / `AIza*` / bearer tokens, and PEM blocks before sending prompts or diagnostics to Gemini/LLMs.
- **Audit Log**: Every tool invocation (timestamp, `runId`, sanitized args, validation status, duration, exit code) appends atomically as NDJSON/JSON under `.forgemind/audit/<runId>.json`.
- **Run Checkpoints & Undo**: Before the first write/delete/move of a run, original file bytes (or `existed: false` marker) are snapshotted in memory & `.forgemind/checkpoints/<runId>.json`, enabling one-click full workspace undo.
