# Axonnic — EMG Movement Classification Platform

Real-time EMG movement classification using MEACS hardware. A Python ML training pipeline feeds an ONNX model into a Node.js/React app that runs inference in real time — no Python needed at runtime.

## What changed in v0

This version restructures the project into two clean halves:

- **Training (Python):** Classical ML pipeline (RF, SVM, LDA, GradientBoosting, KNN) with optional MLP/CNN. Models are exported to ONNX and consumed by the runtime app.
- **Runtime (Node.js + React):** TypeScript server handles MEACS device connections, real-time ONNX inference, and serves a React UI for live monitoring, data labelling, and model management. PostgreSQL backs recordings, segments, and model metadata.
- **Label workflow:** The web UI lets you load raw recordings (.sig, .npy, .csv), visualize channels, mark movement segments, and export labelled data for retraining — all in-browser.
- **Database layer:** PostgreSQL stores recordings, labelled segments, trained model metadata, and trial groupings.
- **Docker support:** One command to run the full stack locally.

## Quick start with Docker

The fastest way to run everything locally. Requires [Docker](https://docs.docker.com/get-docker/) and Docker Compose.

```bash
# 1. Clone the repo
git clone https://github.com/i-use-arch-linux-btw/Axonnic.git
cd Axonnic

# 2. Copy the environment template
cp .env.example .env

# 3. Start the stack (Postgres + app)
docker compose up --build
```

The app will be available at **http://localhost:5000**. The MEACS device listener runs on TCP port **45453**.

To stop:

```bash
docker compose down          # stop containers
docker compose down -v       # stop and remove database volume
```

### What Docker runs

| Service | Image | Ports |
|---------|-------|-------|
| **db** | `postgres:16-alpine` | 5433 → 5432 |
| **app** | Built from `Dockerfile` | 5000 (web), 45453 (MEACS TCP) |

Database migrations run automatically on app startup. Model files in `models/` and data in `data/` are mounted as volumes so changes persist across restarts.

## Running without Docker

### Prerequisites

- **Node.js 20+**
- **PostgreSQL 14+** (running on port 5433 or adjust `.env`)
- **Python 3.10+** (only for training)

### 1. Set up the database

```bash
createdb -p 5433 axonnic
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env — set AXONNIC_DB_HOST, AXONNIC_DB_PORT, AXONNIC_DB_USER, AXONNIC_DB_PASSWORD
```

### 3. Train a model (Python, one-time)

```bash
pip install -r requirements.txt

# Quick demo with sample data
python scripts/setup_training_demo.py
python ml/train.py --mode selection --selection-split 0.2 --seed 42
python ml/export_onnx.py

# Or use your own data in data/
python ml/train.py
python ml/export_onnx.py --model rf
```

### 4. Build and run the app

```bash
cd app-ts
npm install
npm run build        # builds React frontend + compiles TypeScript
npm run migrate:up   # apply database migrations
npm run dev          # start dev server at http://localhost:5000
```

For production:

```bash
npm run start        # runs compiled JS (no tsx)
```

### Frontend development (hot reload)

```bash
# Terminal 1 — API server
cd app-ts && npm run dev

# Terminal 2 — Vite dev server (proxies /api to localhost:5000)
cd app-ts/frontend && npm run dev
```

## Project structure

```
Axonnic/
├── app-ts/                 # Runtime app (Node.js + React)
│   ├── src/                # TypeScript server (inference, MEACS listener, API)
│   └── frontend/           # React + Vite + Tailwind + shadcn/ui
├── ml/                     # Python training pipeline
│   ├── train.py            # Train classical models (RF, SVM, LDA, GB, KNN)
│   ├── export_onnx.py      # Export best model to ONNX
│   ├── dataset.py          # Data loader (CSV, NPY, .sig)
│   └── features/           # Feature extraction (matches app-ts/src/features.ts)
├── models/                 # Trained model artifacts (.onnx, .joblib, metadata)
├── data/                   # Training data and labelling workspace
│   ├── raw/                # Raw recordings (read-only)
│   └── movement_labels/    # Exported labelled segments
├── config/                 # Feature set config (feature_sets.yaml)
├── scripts/                # Utilities (demo setup, data conversion, pcap replay)
├── storage/                # Runtime file storage (recordings, segments)
├── docker-compose.yml      # Full stack: Postgres + app
├── Dockerfile              # Multi-stage build for the Node.js app
├── .env.example            # Environment variable template
└── requirements.txt        # Python dependencies (training only)
```

## MEACS device connection

The MEACS device connects **out** to your machine over TCP. Run the listener on the same subnet as the device. Connection details and handshake protocol are in [docs/MEACS_CONNECTION.md](docs/MEACS_CONNECTION.md).

The app-ts server handles this automatically — just make sure port 45453 (or your `AXONNIC_MEACS_PORT`) is open.

## Data and labelling workflow

1. Put raw recordings in `data/raw/` (CSV, NPY, or .sig files)
2. Open the web UI → **Label data** page
3. Load a file, visualize channels, click to mark segment start/end, choose a movement label
4. Labelled segments are exported to `data/movement_labels/{movement}/`
5. Retrain: `AXONNIC_DATA_DIR=data/movement_labels python ml/train.py`

See [data/README.md](data/README.md) for the full data layout and labelling details.

## Configuration

All parameters are set via environment variables with the `AXONNIC_` prefix. See `.env.example` for the full list. Key settings:

| Variable | Default | Description |
|----------|---------|-------------|
| `AXONNIC_WEB_PORT` | 5000 | HTTP server port |
| `AXONNIC_MEACS_PORT` | 45453 | TCP listener for MEACS device |
| `AXONNIC_DB_HOST` | localhost | PostgreSQL host |
| `AXONNIC_DB_PORT` | 5433 | PostgreSQL port |
| `AXONNIC_DATA_DIR` | ./data | Training data directory |
| `AXONNIC_MODELS_DIR` | ./models | Model artifacts directory |
| `AXONNIC_FEATURE_SET` | full | Feature set (primary, full, etc.) |
| `AXONNIC_STORAGE_ROOT` | ./storage | Runtime file storage |

## Testing

```bash
# Python module check
python3 -c "from ml.dataset import load_segments; print(len(load_segments()))"

# App build + smoke test
cd app-ts && npm run build && npm run dev
curl -s http://127.0.0.1:5000/api/status
```
