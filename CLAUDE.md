# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Axonnic** — a real-time EMG movement classification platform using MEACS hardware. Two clean halves:

- **Runtime (Node.js/TypeScript + React):** `app-ts/` — MEACS TCP listener, ONNX inference, label/recording APIs, React SPA for live monitoring, labelling, and model management
- **Training (Python):** `ml/` — classical ML pipeline (RF, SVM, LDA, GradientBoosting, KNN) + optional MLP/CNN, exports ONNX artifacts consumed by the runtime

No Python at runtime. The Node server loads the ONNX model directly via `onnxruntime-node`.

## Development Commands

### Full stack (Docker — preferred)
```bash
docker compose up --build        # Postgres + app at http://localhost:5000
docker compose down              # stop
docker compose down -v           # stop + remove DB volume
```

### Without Docker
```bash
# Terminal 1 — API + static serving
cd app-ts && npm run dev         # http://localhost:5000

# Terminal 2 — Vite dev server (hot reload, proxies /api to :5000)
cd app-ts/frontend && npm run dev  # http://localhost:5173
```

### Build (production)
```bash
cd app-ts && npm run build       # frontend build + TypeScript compile
cd app-ts && npm run start       # run compiled JS (no tsx)
```

### Tests
```bash
cd app-ts && npm test            # tsx --test src/*.test.ts
```

Individual test files: `tsx src/live-demo-sig.test.ts`

### Python training
```bash
pip install -r requirements.txt
python ml/train.py               # train all models
python ml/export_onnx.py         # export best model to ONNX
```

## Environment Variables

Copy `.env.example` to `.env` in the project root. All variables use the `AXONNIC_` prefix and are read centrally in `app-ts/src/config.ts`.

| Variable | Default | Description |
|----------|---------|-------------|
| `AXONNIC_WEB_PORT` | 5000 | HTTP server port |
| `AXONNIC_MEACS_PORT` | 45453 | TCP listener for MEACS device |
| `AXONNIC_DB_HOST` | localhost | PostgreSQL host |
| `AXONNIC_DB_PORT` | 5433 | PostgreSQL port |
| `AXONNIC_DATA_DIR` | ./data | Training data root |
| `AXONNIC_MODELS_DIR` | ./models | Model artifacts directory |
| `AXONNIC_FEATURE_SET` | full | Feature set key |
| `AXONNIC_STORAGE_ROOT` | ./storage | Runtime file storage |
| `AXONNIC_ONNX_MODEL_PATH` | models/movement_model.onnx | Override ONNX model path |
| `AXONNIC_ONNX_META_PATH` | models/movement_model_meta.json | Override model metadata path |

No raw `process.env` access outside `config.ts` — all config is read there and exported as the typed `config` object.

## Architecture

### Backend (`app-ts/src/`)

```
app-ts/src/
  server.ts              — HTTP API + MEACS TCP/UDP listener + mDNS + static serving
  config.ts              — Central typed config (all AXONNIC_* env vars)
  inference.ts           — ONNX session loader + prediction (onnxruntime-node)
  features.ts            — Runtime feature extraction (must stay in sync with ml/features/)
  meacs-frames.ts        — Frame parser for raw MEACS stream bytes
  meacs-decode.ts        — Channel sample decoder
  live-preview-buffer.ts — Ring buffer for live channel data
  live-preview-aggregate.ts — Aggregation modes (rms, mean, peak, …)
  live-demo-sig.ts       — .sig file decode + aux pulse detection for label UI
  npy-parser.ts          — NumPy .npy file reader
  recordings-db.ts       — File-based recordings catalog (JSON, no DB required)
```

**Request flow:** HTTP request → route handler in `server.ts` → `config` for paths → `inference.ts` for predictions → JSON response.

**MEACS flow:** MEACS device connects out over TCP to port `AXONNIC_MEACS_PORT` → `server.ts` handshake → `meacs-frames.ts` parse → `meacs-decode.ts` decode → `live-preview-buffer.ts` ring → `inference.ts` predict → SSE push to browser.

**ONNX inference:** `inference.ts` loads `movement_model.onnx` + `movement_model_meta.json` at startup. Features extracted in `features.ts` must match the Python training pipeline in `ml/features/`.

### Frontend (`app-ts/frontend/src/`)

```
frontend/src/
  pages/
    LandingPage.tsx        — Home / connection status
    LivePage.tsx           — Live EMG stream + real-time predictions
    MonitorPage.tsx        — Historical channel monitor with aggregation
    LabelPage.tsx          — Load recordings, visualize, mark segments, export labels
    RecordingsPage.tsx     — Browse recording catalog
    RecordingDetailPage.tsx — Single recording detail
    ModelsPage.tsx         — Model management (activate, view metadata)
    SettingsPage.tsx       — App config
  components/
    AppShell.tsx / AppSidebar.tsx — App layout and navigation
    StackedChannelCharts.tsx — Multi-channel EMG visualization
    SegmentCropPreview.tsx   — Segment preview for labelling
    StatusBar.tsx / ConnectionIndicator.tsx — Device connection state
    ui/                    — shadcn/ui primitives
  hooks/                   — Custom React hooks
  lib/                     — API client, utilities
```

**API calls:** Frontend fetches `/api/*`. In dev the Vite server proxies `/api` to `localhost:5000`. In production, the Node server serves the built frontend and handles all routes.

### Python Training (`ml/`)

```
ml/
  train.py           — Train RF, SVM, LDA, GradientBoosting, KNN; selects best
  export_onnx.py     — Export winner to ONNX + write metadata JSON
  dataset.py         — Data loader (CSV, NPY, .sig)
  inference.py       — Python-side inference for validation
  models_registry.py — Model artifact registry
  train_mlp.py       — Optional MLP
  train_cnn.py       — Optional CNN
  features/          — Feature extraction (must stay in sync with app-ts/src/features.ts)
```

## Subagents

Project agents live in `.claude/agents/`. Use them by name or let them auto-delegate.

| Agent | Model | When to use |
|-------|-------|-------------|
| `explorer` | Haiku | Any search, file discovery, read-only analysis — fast |
| `reviewer` | Sonnet | After writing/modifying code — quality, security, TypeScript |
| `debugger` | Sonnet → Opus | Any error, stack trace, or unexpected behavior — escalates model if stuck |
| `feature-planner` | Opus | Before implementing anything 3+ files — produces file-level spec |
| `test-runner` | Sonnet | After implementation — runs tests in worktree isolation, fixes failures |

**Parallel pattern** (independent tasks — send in one message):
```
Use explorer to find all API routes AND use reviewer to check the inference module
```

**Sequential pattern** (dependent tasks):
```
Use feature-planner to spec the new feature → review the plan → use debugger to implement
```

**Worktree isolation**: `test-runner` uses `isolation: worktree` — runs in a separate git worktree so test execution never pollutes the main working directory.

## Working Rules

### 1. Plan Mode Default
- Enter plan mode for ANY non-trivial task (3+ steps or architectural decisions)
- If something goes sideways, STOP and re-plan immediately — don't keep pushing
- Use plan mode for verification steps, not just building
- Write detailed specs upfront to reduce ambiguity

### 2. Subagent Strategy
- Use subagents liberally to keep main context window clean
- Offload research, exploration, and parallel analysis to subagents
- For complex problems, throw more compute at it via subagents
- One task per subagent for focused execution

### 3. Self-Improvement Loop
- After ANY correction from the user: update `tasks/lessons.md` with the pattern
- Write rules for yourself that prevent the same mistake
- Ruthlessly iterate on these lessons until mistake rate drops
- Review lessons at session start for relevant project

### 4. Verification Before Done
- Never mark a task complete without proving it works
- Diff behavior between main and your changes when relevant
- Ask yourself: "Would a staff engineer approve this?"
- Run tests, check logs, demonstrate correctness

### 5. Demand Elegance (Balanced)
- For non-trivial changes: pause and ask "is there a more elegant way?"
- If a fix feels hacky: "Knowing everything I know now, implement the elegant solution"
- Skip this for simple, obvious fixes — don't over-engineer
- Challenge your own work before presenting it

### 6. Autonomous Bug Fixing
- When given a bug report: just fix it. Don't ask for hand-holding
- Point at logs, errors, failing tests — then resolve them
- Zero context switching required from the user
- Go fix failing CI tests without being told how

## Task Management

1. **Plan First**: Write plan to `tasks/todo.md` with checkable items
2. **Verify Plan**: Check in before starting implementation
3. **Track Progress**: Mark items complete as you go
4. **Explain Changes**: High-level summary at each step
5. **Document Results**: Add review section to `tasks/todo.md`
6. **Capture Lessons**: Update `tasks/lessons.md` after corrections

## Core Principles

- **Simplicity First**: Make every change as simple as possible. Impact minimal code.
- **No Laziness**: Find root causes. No temporary fixes. Senior developer standards.
- **No destructive broad operations**: Never delete entire directories, drop database tables, force-push, or reset --hard without explicit user instruction for that exact operation.
- **Test as you build**: Verify everything works. Clear test code after validation.
- **No self-citation in git**: Do not say "co-authored by cursor". State what was changed precisely.
- **No extra dev server**: If the dev server is already running, do not launch another one.
- **Dev/prod separation**: Keep localhost and local DB for development. ONLY PUSH WHEN TOLD TO. ALL DEV IN LOCAL DEV VERSION.
- **Knowledge base**: Always refer to `cursor_project_rules/` and `docs/` to understand project context. Do not code outside of that context.
- **Verify before presenting**: Always verify information from context before presenting. No speculation without evidence.
- **Follow implementation-plan.mdc**: When implementing a new feature, follow steps in order. After each step, update `implementation-plan.mdc` with "Done" and a two-line summary.
- **File-by-file changes**: Make changes file by file.
- **No apologies**: Never use apologies.
- **No summaries**: Do not provide unnecessary summaries. Only summarize if explicitly asked.
- **No inventions**: Don't invent changes other than what's explicitly requested.
- **Preserve existing code**: Don't remove unrelated code or functionalities.
- **Single chunk edits**: Provide all edits for a file in a single chunk.
- **No implementation checks**: Don't ask to verify implementations visible in context. Provide automated checks instead.
- **Explicit variable names**: Prefer descriptive, explicit names over short, ambiguous ones.
- **Performance**: Consider and prioritize code performance where applicable.
- **Security-first**: Always consider security implications when modifying code.
- **Test coverage**: Suggest or include appropriate unit tests for new or modified code.
- **Error handling**: Implement robust error handling and logging where necessary.
- **Modular design**: Encourage modular design principles.
- **No magic numbers**: Replace hardcoded values with named constants — use `config.*` for all tunables.
- **Edge cases**: Always consider and handle potential edge cases.
- **Use assertions**: Include assertions to validate assumptions and catch errors early.
- **Use localhost**: Use localhost where possible.

## Code Conventions

- **Config access:** Use `config.*` from `app-ts/src/config.ts` — never read `process.env` directly elsewhere
- **Logging:** `console.log/warn/error` are used throughout (no custom logger) — match existing style in the file
- **Unknown object types:** `Record<string, unknown>`, not `any`; `Array<Record<string, unknown>>` for arrays
- **Error catch pattern:** `catch (error) { const msg = error instanceof Error ? error.message : 'Unknown' }`
- **Function size:** Keep under 50 lines; extract helpers when growing larger
- **ESM:** Project uses `"type": "module"` — use `.js` extensions in imports, not `.ts`
- **Feature parity:** Any change to feature extraction in `features.ts` must be mirrored in `ml/features/` (and vice versa) — model accuracy depends on this
- **Path alias:** `@/` maps to `app-ts/frontend/src/` in the frontend
