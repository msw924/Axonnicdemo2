"""
Load trained model and run inference on a buffer (window of samples).
Used by the live app for real-time movement prediction.
"""

from __future__ import annotations

import json
from pathlib import Path

from config.env import get_models_dir


def load_model(model_path: Path | None = None, meta_path: Path | None = None):
    models_dir = get_models_dir()
    meta_path = meta_path or models_dir / "movement_model_meta.json"
    meta = json.loads(meta_path.read_text()) if meta_path.is_file() else {"classes": [], "window_samples": 256}
    if model_path is None:
        candidate = models_dir / "movement_model.joblib"
        if not candidate.is_file():
            best = meta.get("best_model", "rf")
            candidate = models_dir / f"movement_model_{best}.joblib"
        model_path = candidate
    import joblib
    model = joblib.load(model_path)
    return model, meta


def predict(model, meta, window_2d: list[list[float]]):
    """
    Run model on one window. window_2d: list of channel arrays.
    Returns (class_label, confidence_or_proba).
    """
    from ml.features import extract_features
    feats = extract_features(window_2d)
    try:
        import numpy as np
        X = np.array([feats], dtype=np.float32)
    except ImportError:
        return meta["classes"][0] if meta["classes"] else "unknown", 0.0
    pred_idx = model.predict(X)[0]
    classes = meta.get("classes", [])
    label = classes[pred_idx] if pred_idx < len(classes) else "unknown"
    if hasattr(model, "predict_proba"):
        proba = model.predict_proba(X)[0]
        conf = float(proba[pred_idx])
    else:
        conf = 1.0
    return label, conf
