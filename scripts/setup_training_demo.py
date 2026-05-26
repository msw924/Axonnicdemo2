"""
One-off: create minimal sample data so ml/train.py and ml/export_onnx.py run.
Run from repo root: python scripts/setup_training_demo.py
Then: python ml/train.py && python ml/export_onnx.py
Uses AXONNIC_DATA_DIR (default data/).
"""

import csv
import random
import sys
from pathlib import Path

_root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_root))

from config.env import get_data_dir


def main() -> None:
    data_dir = get_data_dir()
    data_dir.mkdir(parents=True, exist_ok=True)
    random.seed(42)
    # Two segments, 600 rows each, 8 channels + label (rest/fist)
    for label, fname in [("rest", "rest.csv"), ("fist", "fist.csv")]:
        path = data_dir / fname
        with open(path, "w", newline="") as f:
            w = csv.writer(f)
            for _ in range(600):
                row = [random.gauss(0, 0.5) for _ in range(8)] + [label]
                w.writerow(row)
        print(f"Created {path}")
    print("Next: python ml/train.py  then  python ml/export_onnx.py")


if __name__ == "__main__":
    main()
