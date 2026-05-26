"""
Single entrypoint: run classical models (ml/train.py), optionally MLP and CNN, export ONNX, version artifacts.

Examples:
  python scripts/train_all_emg_models.py --mode selection --selection-split 0.2 --seed 42
  python scripts/train_all_emg_models.py --mode final-all-data --export-model rf --activate
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def _timestamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")


def _copy_training_bundle(models_dir: Path, dest: Path) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    patterns = (
        "movement_model*.onnx",
        "movement_model*.json",
        "movement_model*.joblib",
        "comparison*.json",
        "eval_selection.json",
    )
    for pat in patterns:
        for p in models_dir.glob(pat):
            shutil.copy2(p, dest / p.name)


def _write_active_model(project_root: Path, artifact_dir: Path, models_dir: Path) -> None:
    onnx = artifact_dir / "movement_model.onnx"
    meta = artifact_dir / "movement_model_meta.json"
    payload = {
        "artifact_dir": str(artifact_dir.relative_to(project_root)),
        "onnx_path": str(onnx.relative_to(project_root)),
        "meta_path": str(meta.relative_to(project_root)),
        "activated_at": datetime.now(timezone.utc).isoformat(),
    }
    active_path = models_dir / "active_model.json"
    active_path.write_text(json.dumps(payload, indent=2))
    # Default runtime files at models/ root for backward compatibility
    if onnx.is_file():
        shutil.copy2(onnx, models_dir / "movement_model.onnx")
    if meta.is_file():
        shutil.copy2(meta, models_dir / "movement_model_meta.json")


def main() -> None:
    parser = argparse.ArgumentParser(description="Train EMG models, export ONNX, version artifacts")
    parser.add_argument("--mode", choices=("selection", "final-all-data"), default="selection")
    parser.add_argument("--selection-split", type=float, default=0.2)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--mlp", action="store_true", help="Also run PyTorch MLP training")
    parser.add_argument("--cnn", action="store_true", help="Also run 1D-CNN on raw windows")
    parser.add_argument("--export-model", type=str, default=None, help="Override AXONNIC_EXPORT_MODEL / meta best")
    parser.add_argument(
        "--activate",
        action="store_true",
        help="After export, copy artifact to models/artifacts/<ts>_... and set active_model.json",
    )
    parser.add_argument("--skip-versioned-artifact", action="store_true", help="Do not create models/artifacts/ copy")
    args = parser.parse_args()

    from config.env import get_feature_set, get_models_dir

    train_argv = [
        "train.py",
        "--mode",
        args.mode,
        "--selection-split",
        str(args.selection_split),
        "--seed",
        str(args.seed),
    ]
    from ml import train as train_classical

    _old_argv = sys.argv
    try:
        sys.argv = train_argv
        train_classical.main()
    finally:
        sys.argv = _old_argv

    if args.mlp:
        try:
            from ml import train_mlp

            train_mlp.main()
        except Exception as e:
            print(f"MLP training skipped: {e}", file=sys.stderr)

    if args.cnn:
        try:
            from ml import train_cnn

            train_cnn.main()
        except Exception as e:
            print(f"CNN training skipped: {e}", file=sys.stderr)

    if args.export_model is not None:
        os.environ["AXONNIC_EXPORT_MODEL"] = args.export_model

    from ml import export_onnx

    _old_argv = sys.argv
    try:
        exp_argv = ["export_onnx.py"]
        if args.export_model:
            exp_argv += ["--model", args.export_model]
        sys.argv = exp_argv
        export_onnx.main()
    finally:
        sys.argv = _old_argv

    models_dir = get_models_dir()
    project_root = ROOT
    meta_path = models_dir / "movement_model_meta.json"
    feature_set = get_feature_set()
    model_tag = args.export_model
    if not model_tag and meta_path.is_file():
        try:
            model_tag = json.loads(meta_path.read_text()).get("best_model", "model")
        except (json.JSONDecodeError, OSError):
            model_tag = "model"

    artifact_dir: Path | None = None
    if not args.skip_versioned_artifact or args.activate:
        art_name = f"{_timestamp()}_{model_tag}_{feature_set}".replace("+", "_")
        artifact_dir = models_dir / "artifacts" / art_name
        _copy_training_bundle(models_dir, artifact_dir)
        print(f"Versioned artifact bundle: {artifact_dir}")
    if args.activate and artifact_dir is not None:
        _write_active_model(project_root, artifact_dir, models_dir)
        print(f"Active model set -> {models_dir / 'active_model.json'}")


if __name__ == "__main__":
    main()
