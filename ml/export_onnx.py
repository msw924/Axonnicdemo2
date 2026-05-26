"""
Export trained sklearn (or XGBoost) model to ONNX so Node can run inference without Python.
Run after ml/train.py. Paths and model selection from config (AXONNIC_MODELS_DIR, AXONNIC_EXPORT_MODEL).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

_project_root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_project_root))

from config.env import get_export_model, get_models_dir


def main() -> None:
    models_dir = get_models_dir()
    project_root = Path(__file__).resolve().parent.parent
    default_meta = models_dir / "movement_model_meta.json"
    default_onnx = models_dir / "movement_model.onnx"

    parser = argparse.ArgumentParser(description="Export trained model to ONNX")
    parser.add_argument("--model", type=str, default=None, help="Model name (e.g. rf, svm_linear). Default: from meta best_model or rf")
    parser.add_argument("--meta-out", type=str, default=None, help="Path for movement_model_meta.json (default: models/)")
    parser.add_argument("--onnx-out", type=str, default=None, help="Path for movement_model.onnx (default: models/)")
    args = parser.parse_args()

    def _resolve(p: str | None, default: Path) -> Path:
        if not p or not p.strip():
            return default
        raw = Path(p.strip())
        return raw if raw.is_absolute() else project_root / raw

    meta_path = _resolve(args.meta_out, default_meta)
    onnx_path = _resolve(args.onnx_out, default_onnx)

    model_name = args.model or get_export_model()
    # Read source meta: prefer the canonical models/ meta (always up to date after train.py)
    source_meta = default_meta if default_meta.is_file() else meta_path
    if not source_meta.is_file():
        print(f"Run ml/train.py first. Not found: {source_meta}", file=sys.stderr)
        sys.exit(1)
    meta = json.loads(source_meta.read_text())
    if not model_name:
        model_name = meta.get("best_model", "rf")

    joblib_path = models_dir / f"movement_model_{model_name}.joblib"
    if not joblib_path.is_file():
        fallback_path = models_dir / "movement_model.joblib"
        if fallback_path.is_file():
            joblib_path = fallback_path
        else:
            print(f"Model not found: {joblib_path}. Run ml/train.py or choose --model from {list(models_dir.glob('movement_model_*.joblib'))}", file=sys.stderr)
            sys.exit(1)

    try:
        import joblib
        from skl2onnx import convert_sklearn
        from skl2onnx.common.data_types import FloatTensorType
    except ImportError as e:
        print(f"Install: pip install joblib skl2onnx onnx. {e}", file=sys.stderr)
        sys.exit(1)

    onnx_path.parent.mkdir(parents=True, exist_ok=True)
    meta_path.parent.mkdir(parents=True, exist_ok=True)

    model = joblib.load(joblib_path)
    n_features = getattr(model, "n_features_in_", meta.get("n_features", 32))
    meta["n_features"] = n_features
    meta["model_type"] = model_name

    # XGBoost and other non-sklearn: use onnxmltools
    model_type = type(model).__module__ + "." + type(model).__name__
    if "xgboost" in model_type.lower():
        try:
            from onnxmltools import convert_xgboost
            from onnxconverter_common.data_types import FloatTensorType as OTTFloat
            initial_type = [("float_input", OTTFloat([1, n_features]))]
            onnx_model = convert_xgboost(model, initial_types=initial_type, target_opset=14)
        except ImportError as e:
            print(f"XGBoost export needs: pip install onnxmltools onnxconverter-common. {e}", file=sys.stderr)
            sys.exit(1)
    else:
        initial_type = [("float_input", FloatTensorType([1, n_features]))]
        # zipmap=False: output class probabilities as a plain float tensor rather than a
        # ZipMap dict — onnxruntime-node does not support the ZipMap operator.
        options = {type(model): {"zipmap": False}}
        onnx_model = convert_sklearn(model, initial_types=initial_type, target_opset=14, options=options)

    with open(onnx_path, "wb") as f:
        f.write(onnx_model.SerializeToString())
    meta_path.write_text(json.dumps(meta, indent=2))
    print(f"Exported {model_name} -> {onnx_path}. Meta: {meta_path}")


if __name__ == "__main__":
    main()
