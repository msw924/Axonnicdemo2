"""
Convert NPY EMG signal files to CSV and write into data/raw/ for the labelling UI.
Reads from data/live_demo/_cache_emg/*_EMG_raw_signal.npy, writes data/raw/<stem>_signal.csv.
One row per sample; columns = channel values (no label column).
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

CACHE_DIR = ROOT / "data" / "live_demo" / "_cache_emg"
RAW_DIR = ROOT / "data" / "raw"


def main() -> None:
    import numpy as np

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    if not CACHE_DIR.is_dir():
        print(f"Not found: {CACHE_DIR}", file=sys.stderr)
        sys.exit(1)

    count = 0
    for p in sorted(CACHE_DIR.glob("*_EMG_raw_signal.npy")):
        arr = np.load(p)
        if arr.ndim != 2:
            print(f"Skip {p.name}: ndim={arr.ndim}", file=sys.stderr)
            continue
        if arr.shape[0] < arr.shape[1]:
            rows = arr
        else:
            rows = arr.T
        stem = p.stem.replace("_EMG_raw_signal", "").replace("_", "-")
        out = RAW_DIR / f"{stem}_signal.csv"
        np.savetxt(out, rows, delimiter=",", fmt="%.6g")
        print(out.relative_to(ROOT))
        count += 1
    print(f"Wrote {count} CSV(s) to {RAW_DIR.relative_to(ROOT)}/")


if __name__ == "__main__":
    main()
