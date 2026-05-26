# Axonnic Developer Handoff

This document is the onboarding and implementation handoff for `Axonnic`.
It explains project purpose, structure, runtime flow, training flow, key files, and operational runbooks.

## 1) Project Purpose

`Axonnic` is an EMG movement-classification system with two main parts:

1. **Live runtime app (TypeScript/Node + React)**  
   - Accepts MEACS device stream data over TCP.  
   - Parses and decodes incoming frames to channel samples.  
   - Runs ONNX inference in Node.  
   - Serves a web UI for live prediction and data labeling.
   - Labelling works great, direct connection is fucked.

2. **Training pipeline (Python)**  
   - Loads labeled EMG data from CSV/NPY datasets.  
   - Extracts features and trains multiple ML models.  
   - Compares models, selects a winner, and exports ONNX artifacts used by the Node runtime.
   - Not very advanced rn

## 2) High-Level Architecture

### Runtime (no Python process required)

- **Backend:** `app-ts/src/server.ts`  
  - MEACS handshake + stream listener - fucked
  - Labeling APIs  
  - Model management APIs  
  - Static serving of built frontend (`app-ts/dist-ui`)
- **Inference engine:** `app-ts/src/inference.ts`  
  - Loads ONNX model + metadata  
  - Extracts features (`app-ts/src/features.ts`)  
  - Performs prediction with `onnxruntime-node`
- **Frontend SPA:** `app-ts/frontend/`  
  - `LivePage` for live status/model control  
  - `LabelPage` for segment labeling and crop export

### Training + export (Python)

- **Dataset ingestion + windowing:** `ml/dataset.py`
- **Feature extraction registry:** `ml/features/`
- **Classical model training/comparison:** `ml/train.py`
- **ONNX export:** `ml/export_onnx.py`
- **Orchestration script:** `scripts/train_all_emg_models.py`

## 3) Repository Structure (What Matters)

- `app-ts/`  
  - Runtime Node server + ONNX inference + frontend build integration
- `app-ts/src/`  
  - `server.ts` - HTTP API + MEACS listener + model activation
  - `config.ts` - env-driven config for ports/paths/runtime
  - `inference.ts` - ONNX session and prediction path
  - `features.ts` - runtime feature extraction
  - `meacs-frames.ts`, `meacs-decode.ts` - stream/frame decode path
  - `live-demo-sig.ts`, `npy-parser.ts` - label data loading helpers
- `app-ts/frontend/src/pages/`  
  - `LivePage.tsx`, `LabelPage.tsx`
- `ml/`  
  - Python training/evaluation/export stack
- `scripts/`  
  - training orchestration, quality checks, conversion utilities, pcap replay
- `data/`  
  - raw and labeled data workspace, manifest files
- `models/`  
  - active model files, comparisons/evaluations, optional versioned artifacts
- `config/env.py`  
  - central Python env loading and default path resolution
- `README.md`, `docs/MEACS_CONNECTION.md`, `data/README.md`  
  - operational docs for setup and data workflow

## 4) Configuration Model (Environment Variables)

The project is env-driven. Copy `.env.example` to `.env` in repo root.

Core variables:

- `AXONNIC_DATA_DIR` - training input root (default `./data`)
- `AXONNIC_MODELS_DIR` - model output root (default `./models`)
- `AXONNIC_FEATURE_SET` - feature set name used by training and expected by runtime
- `AXONNIC_MEACS_PORT` - MEACS TCP listener port (default `45453`)
- `AXONNIC_WEB_PORT` - HTTP server/UI port (default `5000`)
- `AXONNIC_ONNX_MODEL_PATH` / `AXONNIC_ONNX_META_PATH` - optional runtime override paths
- `AXONNIC_LABEL_MIN_SEGMENT_SAMPLES` / `AXONNIC_LABEL_REJECT_SHORT` - label-save guard rails

Important requirement:

- Runtime feature extraction in `app-ts/src/features.ts` must stay aligned with training feature definitions in `ml/features/` for the chosen `AXONNIC_FEATURE_SET`.

## 5) Local Setup and Runbook

## Python setup (training/export)

```bash
pip install -r requirements.txt
```

## App setup (runtime + UI)

```bash
cd app-ts
npm install
```

## Build and run integrated app

```bash
cd app-ts
npm run build
npm run dev # I just use dev without build
```

This runs Node server and serves built frontend from the same process.
Open `http://127.0.0.1:<AXONNIC_WEB_PORT>`.

## Frontend-only hot reload workflow

Terminal A:

```bash
cd app-ts
npm run dev
```

Terminal B:

```bash
cd app-ts/frontend
npm run dev
```

Vite proxies `/api` to `127.0.0.1:<AXONNIC_WEB_PORT>`.

## 6) MEACS Runtime Data Flow

1. Device connects to host TCP listener on `AXONNIC_MEACS_PORT`.
2. Handshake executes (`0x81`, `0x82`, `0x85`, then `0x80` stream start). (from what we have understood from wireshark)
3. Raw stream is buffered and split into frames.
4. Frames are decoded into EMG channel samples.
5. Sliding window is formed (`window_samples x num_channels` based on model metadata).
6. Features are extracted and fed to ONNX.
7. Prediction is optionally smoothed and exposed via API/UI.

Reference docs:

- `docs/MEACS_CONNECTION.md`
- `app-ts/src/server.ts`
- `app-ts/src/meacs-frames.ts`
- `app-ts/src/meacs-decode.ts`

## 7) HTTP API Surface (Backend)

Primary runtime endpoints:

- `GET /api/status`
- `GET /api/prediction`

Labeling endpoints:

- `GET /api/label/files`
- `GET /api/label/config`
- `GET /api/label/data`
- `GET /api/label/live-demo-catalog`
- `GET /api/label/trial-labels`
- `GET /api/label/timestamps-pdf`
- `GET /api/label/segments`
- `POST /api/label/segment`

Model management endpoints:

- `GET /api/models`
- `GET /api/models/active`
- `POST /api/models/validate`
- `POST /api/models/activate`

Implementation source: `app-ts/src/server.ts`.

## 8) Training and Model Lifecycle

### Input data expectations

- CSV segments with channel values and label column.
- NPY segments with sidecar labels (`.json`/`.txt`) or manifest/default-label configuration.
- `data/labelling.json` is used for grouped splits and segment traceability.

### Selection mode (recommended first)

Runs grouped train/validation split and compares multiple models (macro-F1 based selection).

```bash
python ml/train.py --mode selection --selection-split 0.2 --seed 42
python ml/export_onnx.py
```

### Final mode

Retrains selected model on full data for final artifact.

```bash
python ml/train.py --mode final-all-data
python ml/export_onnx.py
```

### Orchestrated flow (single command)

```bash
python scripts/train_all_emg_models.py --mode selection
```

Can optionally version artifacts and update active model pointers (`models/active_model.json`).

## 9) Data Layout and Labeling Workflow

See `data/README.md` for full details.

Key locations:

- `data/raw/` - source recordings for label UI (read-only by design)
- `data/movement_labels/` - cropped output segments from labeling
- `data/labelling.json` - manifest for saved segments and metadata
- `data/live_demo/` - local-only large assets and trial overlays (not tracked in git)

Label workflow:

1. Load file in Label page.
2. Mark start/end sample range.
3. Choose movement type (or custom label).
4. Save segment through API.
5. Cropped CSV is written to movement label tree and manifest is updated.

## 10) Artifacts in `models/`

Typical artifacts include:

- `movement_model_<name>.joblib` - Python model binaries
- `movement_model_meta.json` - class list, window settings, feature metadata
- `movement_model.onnx` - active ONNX used by Node inference
- `comparison.json` / `comparison_final.json` - model metrics summary
- `eval_selection.json` - grouped split evaluation details
- `artifacts/<timestamp>_<model>_<feature_set>/` - optional versioned bundles
- `active_model.json` - pointer for currently activated model bundle

## 11) Developer Guardrails

- Keep runtime and training feature pipelines consistent for the active feature set.
- Preserve grouped split logic to avoid leakage between train/validation windows.
- Do not assume `data/live_demo/` exists after clone; it is local, not versioned.
- Maintain env-driven behavior; avoid hardcoded paths/ports.
- Validate ONNX + metadata compatibility before model activation.

## 12) Fast Onboarding Checklist

1. Read `README.md`, `docs/MEACS_CONNECTION.md`, `data/README.md`.
2. Copy `.env.example` to `.env` and confirm `AXONNIC_DATA_DIR`/`AXONNIC_MODELS_DIR`.
3. Install Python deps and run training/export once.
4. Install `app-ts` deps and run `npm run build && npm run dev`.
5. Verify `GET /api/status` responds and UI loads.
6. Open Label page and test loading/saving one sample segment.
7. Confirm active ONNX/meta are in `models/` and runtime inference starts.

## 13) Primary Entry Points for New Work

- Runtime behavior and APIs: `app-ts/src/server.ts`
- Inference contract: `app-ts/src/inference.ts`
- Runtime feature logic: `app-ts/src/features.ts`
- Training strategy/evaluation: `ml/train.py`
- Dataset contract/windowing: `ml/dataset.py`
- Export path for runtime compatibility: `ml/export_onnx.py`

If any change touches feature extraction, update both Python and TypeScript sides in the same change.
