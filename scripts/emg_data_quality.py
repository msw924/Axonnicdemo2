#!/usr/bin/env python3
"""
Pre-train data quality checks for movement label CSVs.
Run: python scripts/emg_data_quality.py
Env: AXONNIC_DATA_DIR (default data/movement_labels via project data dir).
"""

from __future__ import annotations

import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from config.env import get_data_dir, get_project_root
from ml.dataset import load_segment_records


def _file_hash(path: Path, max_bytes: int = 2_000_000) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        h.update(f.read(max_bytes))
    return h.hexdigest()[:16]


def main() -> int:
    data_dir = get_data_dir()
    labelling = get_project_root() / "data" / "labelling.json"
    if not data_dir.is_dir():
        print(f"Data dir missing: {data_dir}", file=sys.stderr)
        return 1

    records = load_segment_records(data_dir)
    if not records:
        print("No segments loaded.", file=sys.stderr)
        return 1

    by_label: Counter[str] = Counter()
    by_group: Counter[str] = Counter()
    empty_paths: list[str] = []
    short_paths: list[str] = []
    hashes: dict[str, list[str]] = {}

    for r in records:
        by_label[r.label] += 1
        by_group[r.group_id] += 1
        n = len(r.samples[0]) if r.samples and r.samples[0] else 0
        if n == 0:
            empty_paths.append(str(r.source_path))
        elif n < 64:
            short_paths.append(f"{r.source_path} ({n} rows)")

        try:
            h = _file_hash(Path(r.source_path))
            hashes.setdefault(h, []).append(str(r.source_path))
        except OSError:
            pass

    print("=== EMG data quality ===")
    print(f"data_dir: {data_dir}")
    print(f"segments: {len(records)}")
    print(f"unique groups: {len(by_group)}")
    print("per-label segment files:")
    for lab, c in sorted(by_label.items()):
        print(f"  {lab!r}: {c}")

    if labelling.is_file():
        try:
            man = json.loads(labelling.read_text())
            nseg = len(man.get("segments", []))
            print(f"labelling.json segments: {nseg}")
        except json.JSONDecodeError:
            print("labelling.json: invalid JSON", file=sys.stderr)

    dupes = {h: paths for h, paths in hashes.items() if len(paths) > 1}
    if dupes:
        print("WARNING: possible duplicate file content (first 2MB hash):")
        for _h, paths in dupes.items():
            print(" ", paths)

    if empty_paths:
        print("ERROR: empty segments:", file=sys.stderr)
        for p in empty_paths[:20]:
            print(" ", p, file=sys.stderr)
        return 1

    if short_paths:
        print("WARNING: very short segments (<64 samples):")
        for p in short_paths[:20]:
            print(" ", p)

    min_groups_per_class = 2
    label_groups: dict[str, set[str]] = {}
    for r in records:
        label_groups.setdefault(r.label, set()).add(r.group_id)
    for lab, gs in sorted(label_groups.items()):
        if len(gs) < min_groups_per_class:
            print(
                f"WARNING: label {lab!r} has only {len(gs)} distinct group(s); "
                f"80/20 group split may be unstable."
            )

    print("OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
