"""
Optional: one-off conversion of your data into the format expected by ml/dataset.py.
Uses AXONNIC_DATA_DIR (default data/). Adapt this script to output CSV or NPY + label files.
Example: read custom format, write CSV with columns [t, ch0, ch1, ..., label].
"""

import sys
from pathlib import Path

_root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_root))

from config.env import get_data_dir


def main() -> None:
    data_dir = get_data_dir()
    if not data_dir.is_dir():
        data_dir.mkdir(parents=True)
        print(f"Created {data_dir}. Put your raw data here and adapt this script.")
        return
    for p in data_dir.rglob("*"):
        if p.suffix.lower() in (".csv", ".npy"):
            continue
        # Add your conversion logic here
        print(f"Skip (add conversion): {p}")


if __name__ == "__main__":
    main()
