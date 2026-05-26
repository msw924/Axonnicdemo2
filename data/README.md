# Data directory

**`data/live_demo/`** is **not tracked in git** (see root `.gitignore`). If you use live-demo recordings, overlays, or `_cache_emg`, create `data/live_demo/` on your machine and copy in your trial folders, cache, `trial_labels.json`, and `Live_demo_time_stamps.pdf` as needed. The root **README** describes the same setup in the Section B “Data” notes.

## Layout

- **`raw/`** — Put your raw recording files here (CSV or NPY). The app **never writes** to this folder; it is read-only for the labelling UI. The label UI lists files here and under `live_demo/_cache_emg/` (cached NPY).
- **`movement_labels/`** — All cropped output from the label API: movement-based saves (subfolders per canonical slug: `fist/`, `Wrist_Flexion/`, `3-Finger_Flexion/`, `other/`, …) and non–movement saves under `_import/{label}/` (UUID filenames). Filenames are deterministic for movement saves: `{sourceBasename}_{movementSlug}.csv`, or `{sourceBasename}_other_{customSlug}.csv` under `other/`. The Python loader’s `rglob("*.csv")` picks up all nested CSVs if you point `AXONNIC_DATA_DIR` at `movement_labels/` or `data/`.
- **`labelling.json`** — Manifest of all saved segments: source file, sample range, label, and path to the cropped file. Single source of truth; do not edit by hand unless you know what you’re doing.

You can also keep other CSVs or NPY files directly under `data/` for the legacy training path (see below).

## Live demo `*.sig` (EMG / AUX)

The Label page can load **`live_demo/PaPi*/…_EMG_raw.sig`** directly (Node decode, no SciPy notch—DC removal and scaling match `data/live_demo/live_demo_project/label_windows.py`). Optional **`…_AUX1_raw.sig`** drives AUX pulse edges (red overlay). **Grey movement lines** come from **`data/live_demo/manual_windows.csv`** when present—the same file written by `label_windows.py` (`trial`, `emg_file`, `label`, `start_t`, `end_t`).

- **Catalog** — `GET /api/label/live-demo-catalog` lists trials, EMG paths, preferred DA2, shared AUX path, and whether DA1+DA2 pairing is available.
- **Data** — `GET /api/label/data?path=…&useAux=true|false` and optional `path2=` for dual DA. Responses use `sampleRateHz` and `timeBase: "seconds"` for `.sig`; dual mode returns 64 stacked channels with `dualSplitIndex` 32.
- **Exports** — Cropped CSVs use the full **EMG basename** including `M02DA1` / `M02DA2` so paired saves are unambiguous. **`labelling.json` segment `id`** for movement saves is a **deterministic** 32-hex SHA-256 prefix of `sourcePath|start|end|movementType|customLabel` (not a random UUID). Re-saving the same segment overwrites the same logical id.

## Labelling (no edits to originals)

1. Put raw files in **`data/raw/`** (CSV or NPY; both are listed and loaded by the label UI). If you use **live_demo**, ensure `data/live_demo/` exists locally (not in git): copy `live_demo/_cache_emg/*_EMG_raw_signal.npy` into `raw/` if you want those files in the dropdown, or keep them only under `live_demo/_cache_emg` and point training at that path via `AXONNIC_DATA_DIR`. When you select a live_demo NPY file, the label UI can show an overlay with the **Live_demo_time_stamps** label order for that trial (from `data/live_demo/trial_labels.json`) and a link to open `data/live_demo/Live_demo_time_stamps.pdf`—place those files locally when you set up `live_demo/`.
2. Open the app → **Label data**.
3. Select a file, then on the chart: first click sets **start**, move the pointer to preview the range, second click sets **end**. Choose one of the six movements or **Other** (with a custom label). Click **Save segment**. If a file with the same name already exists, choose overwrite or cancel.
4. The server writes cropped CSVs under **`movement_labels/`** (and updates **`labelling.json`**). Originals in `raw/` or `live_demo/` are never modified.

## Cropped CSV layout (training vs live)

- **Rows** = time samples; **numeric columns** = channels (typically 32 values per row from the `.sig` / label export pipeline). The **last column** is the movement label string (not treated as a channel).
- **Grouped training**: `data/labelling.json` maps each `croppedPath` to a segment `id` so **M02DA1** and **M02DA2** crops from the same gesture stay in the same train/val **group** (no window leakage).
- **Live inference**: the app builds `window2d` as **one row per channel**, length `window_samples`, assuming samples arrive **interleaved** `ch0, ch1, …, ch_{C-1}` per time step. `movement_model_meta.json` includes `num_channels` after training—decode must fill the buffer in that order.

## Training on labelled data only

**Selection (80/20 by segment group) + metrics:**

```bash
python scripts/emg_data_quality.py
AXONNIC_DATA_DIR=data/movement_labels AXONNIC_FEATURE_SET=full \
  python ml/train.py --mode selection --selection-split 0.2 --seed 42
python ml/export_onnx.py
```

**One-shot (orchestration, optional versioned artifact + activate pointer):**

```bash
AXONNIC_DATA_DIR=data/movement_labels AXONNIC_FEATURE_SET=full \
  python scripts/train_all_emg_models.py --mode selection --selection-split 0.2 --seed 42
```

**Final model on 100% of data** (after picking a winner from `models/comparison.json`):

```bash
AXONNIC_DATA_DIR=data/movement_labels AXONNIC_FEATURE_SET=full \
  python scripts/train_all_emg_models.py --mode final-all-data --export-model rf --activate
```

See `scripts/DEMO_RETRAIN.md` for the full demo-day sequence. The Live page **Model selection** lists `models/artifacts/*` and can validate/activate a bundle (rewrites `models/active_model.json` and copies ONNX/meta to `models/` root).

## Training on other data

If you use CSVs or NPY files elsewhere (e.g. under `data/` with `fist.csv`, `rest.csv`), set `AXONNIC_DATA_DIR` to that path. The loader will use those files as before (one segment per file, label from last column or manifest).
