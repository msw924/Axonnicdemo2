"""
Load existing labeled data for training. Expects data under data/ (or path in config/env).
Schema: segments or windows of (samples, movement_label). Supports CSV, NPY, and manifest for unlabeled NPY.
"""

from __future__ import annotations

import csv
import json
import re
from dataclasses import dataclass
from pathlib import Path

from config.env import (
    get_data_dir as _get_data_dir_from_config,
    get_default_label,
    get_label_manifest_path,
    get_project_root,
)


def _load_label_manifest(manifest_path: Path) -> dict[str, str]:
    """Load manifest: filename or key -> movement label. Supports CSV (key,label) or JSON."""
    if not manifest_path.is_file():
        return {}
    text = manifest_path.read_text().strip()
    if not text:
        return {}
    result: dict[str, str] = {}
    if manifest_path.suffix.lower() == ".json":
        try:
            data = json.loads(text)
            if isinstance(data, dict):
                result = {str(k): str(v) for k, v in data.items()}
        except json.JSONDecodeError:
            pass
    else:
        try:
            reader = csv.reader(text.splitlines())
            for row in reader:
                if len(row) >= 2:
                    result[row[0].strip()] = row[1].strip()
        except Exception:
            pass
    return result


def get_data_dir() -> Path:
    """Training data directory. From AXONNIC_DATA_DIR via config."""
    return _get_data_dir_from_config()


def get_default_labelling_json_path() -> Path:
    """Default manifest path: <project>/data/labelling.json."""
    return get_project_root() / "data" / "labelling.json"


def load_cropped_path_to_segment_id(labelling_path: Path | None = None) -> dict[str, str]:
    """
    Map manifest croppedPath (forward slashes, relative to data/) -> segment id.
    Used to group DA1/DA2 crops from the same labelled interval.
    """
    path = labelling_path or get_default_labelling_json_path()
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text())
    except (json.JSONDecodeError, OSError):
        return {}
    segments = data.get("segments") if isinstance(data, dict) else None
    if not isinstance(segments, list):
        return {}
    out: dict[str, str] = {}
    for row in segments:
        if not isinstance(row, dict):
            continue
        cid = row.get("id")
        cp = row.get("croppedPath")
        if isinstance(cid, str) and isinstance(cp, str):
            norm = cp.replace("\\", "/").lstrip("/")
            out[norm] = cid
    return out


def _normalize_path_rel_to_data(csv_path: Path, data_dir: Path) -> str | None:
    try:
        rel = csv_path.resolve().relative_to(data_dir.resolve())
    except ValueError:
        return None
    return str(rel).replace("\\", "/")


_DA_RE = re.compile(r"M02DA[12]", re.IGNORECASE)


def _parse_recording_key_from_stem(stem: str) -> str | None:
    m = re.search(r"(PaPi\d+_\d+)", stem)
    return m.group(1) if m else None


def _parse_channel_key_from_stem(stem: str) -> str | None:
    m = _DA_RE.search(stem)
    return m.group(0).upper() if m else None


def infer_group_id(
    csv_path: Path,
    data_dir: Path,
    label: str,
    cropped_index: dict[str, str],
) -> str:
    """
    Stable group for train/val split:
    - Prefer `labelling.json` segment id when `croppedPath` is indexed
    - Else group by recording key parsed from filename stem (session-level grouping)
    """
    rel = _normalize_path_rel_to_data(csv_path, data_dir)
    if rel and rel in cropped_index:
        return cropped_index[rel]
    stem = csv_path.stem
    rec = _parse_recording_key_from_stem(stem) or stem
    # Group by recording session to avoid session-level leakage across train/val.
    # (Different movements from the same recording should not be split apart.)
    return rec


@dataclass
class SegmentRecord:
    """One labelled segment with metadata for grouped splits."""

    samples: list[list[float]]
    label: str
    source_path: Path
    group_id: str
    recording_key: str | None
    channel_key: str | None


def load_segments(data_dir: Path | None = None):
    """
    Load labeled segments: list of (samples_2d, label).
    samples_2d: list of channel arrays (each channel is list of float).
    label: str or int movement class (or dict for regression targets).
    """
    records = load_segment_records(data_dir)
    return [(r.samples, r.label) for r in records]


def load_segment_records(
    data_dir: Path | None = None,
    *,
    labelling_json_path: Path | None = None,
) -> list[SegmentRecord]:
    """
    Load segments with group_id and path metadata for grouped CV.
    """
    data_dir = data_dir or get_data_dir()
    if not data_dir.is_dir():
        return []
    manifest_path = get_label_manifest_path()
    label_manifest = _load_label_manifest(manifest_path) if manifest_path else {}
    default_label = get_default_label()
    cropped_index = load_cropped_path_to_segment_id(labelling_json_path)

    records: list[SegmentRecord] = []
    for p in sorted(data_dir.rglob("*.csv")):
        if "_import" in p.parts:
            continue
        try:
            seg, label = _load_csv_segment(p)
            if seg is None:
                continue
            gid = infer_group_id(p, data_dir, label, cropped_index)
            stem = p.stem
            records.append(
                SegmentRecord(
                    samples=seg,
                    label=label,
                    source_path=p,
                    group_id=gid,
                    recording_key=_parse_recording_key_from_stem(stem),
                    channel_key=_parse_channel_key_from_stem(stem),
                )
            )
        except Exception:
            continue

    for p in sorted(data_dir.rglob("*.npy")):
        label_path = p.with_suffix(".json")
        if not label_path.exists():
            label_path = p.with_suffix(".txt")
        if label_path.exists():
            label = _read_label_file(label_path)
        else:
            key_name = p.name
            key_stem = p.stem
            label = label_manifest.get(key_name) or label_manifest.get(key_stem) or default_label
        try:
            import numpy as np

            arr = np.load(p)
            if arr.ndim == 2:
                if arr.shape[0] < arr.shape[1]:
                    seg = [arr[:, c].tolist() for c in range(arr.shape[1])]
                else:
                    seg = [arr[c, :].tolist() for c in range(arr.shape[0])]
                gid = f"npy:{p.stem}"
                records.append(
                    SegmentRecord(
                        samples=seg,
                        label=label,
                        source_path=p,
                        group_id=gid,
                        recording_key=None,
                        channel_key=None,
                    )
                )
        except Exception:
            continue
    return records


def _load_csv_segment(path: Path) -> tuple[list[list[float]] | None, str]:
    with open(path) as f:
        reader = csv.reader(f)
        rows = list(reader)
    if not rows:
        return None, "unknown"
    try:
        float(rows[0][0])
        header = None
    except ValueError:
        header = rows[0]
        rows = rows[1:]
    if not rows:
        return None, "unknown"
    ncols = max(len(r) for r in rows if r)
    if ncols < 2:
        return None, "unknown"
    # Pad ragged rows so column indices stay aligned across the whole file.
    norm_rows: list[list[str]] = []
    short_row_count = 0
    for r in rows:
        if not r:
            continue
        if len(r) < ncols:
            short_row_count += 1
            r = r + [""] * (ncols - len(r))
        norm_rows.append(r)
    rows = norm_rows
    if not rows:
        return None, "unknown"
    label_col = ncols - 1
    labels = set()
    for r in rows:
        if r and label_col < len(r):
            labels.add(r[label_col].strip())
    if len(labels) == 1:
        label = list(labels)[0]
    else:
        label = "unknown"
    # Never treat the label column as an EMG channel (prevents label leakage + variable channel counts).
    seg: list[list[float]] = []
    for c in range(label_col):
        col_vals: list[float] = []
        for r in rows:
            if not r or c >= len(r):
                continue
            try:
                col_vals.append(float(r[c]))
            except ValueError:
                col_vals.append(0.0)
        if col_vals:
            seg.append(col_vals)
    return seg if seg else None, label


def _read_label_file(path: Path) -> str:
    return path.read_text().strip()


def windows_from_segments(segments, window_samples: int, step_samples: int):
    """
    Slice segments into fixed-length windows for training. Yields (window_2d, label).
    window_2d: list of channel arrays, each of length window_samples.
    """
    for seg, label in segments:
        if not seg or not seg[0]:
            continue
        n = len(seg[0])
        for start in range(0, n - window_samples + 1, step_samples):
            end = start + window_samples
            window = [ch[start:end] for ch in seg]
            yield window, label


def windows_from_segment_records(
    records: list[SegmentRecord],
    window_samples: int,
    step_samples: int,
):
    """Yield (window_2d, label, group_id) for each sliding window."""
    for rec in records:
        if not rec.samples or not rec.samples[0]:
            continue
        n = len(rec.samples[0])
        for start in range(0, n - window_samples + 1, step_samples):
            end = start + window_samples
            window = [ch[start:end] for ch in rec.samples]
            yield window, rec.label, rec.group_id
