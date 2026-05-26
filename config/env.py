"""
Central configuration for Axonnic. Loads .env from project root and exposes typed accessors.
All AXONNIC_* env vars are read here; no direct os.environ.get elsewhere.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

# Project root (parent of config/)
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
_ENV_FILE = _PROJECT_ROOT / ".env"

load_dotenv(_ENV_FILE)


def _env(key: str, default: str) -> str:
    value = os.environ.get(key, default)
    return value.strip() if value else default


def _env_int(key: str, default: int) -> int:
    raw = os.environ.get(key)
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


def _env_float(key: str, default: float) -> float:
    raw = os.environ.get(key)
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return default
    try:
        return float(raw.strip())
    except ValueError:
        return default


def _env_path(key: str, default: Path) -> Path:
    raw = os.environ.get(key)
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return default
    p = Path(raw.strip())
    return p if p.is_absolute() else _PROJECT_ROOT / p


def get_project_root() -> Path:
    """Project root directory."""
    return _PROJECT_ROOT


def get_data_dir() -> Path:
    """Training data directory (CSV/NPY or Dropbox path). Env: AXONNIC_DATA_DIR."""
    default = _PROJECT_ROOT / "data"
    return _env_path("AXONNIC_DATA_DIR", default)


def get_models_dir() -> Path:
    """Model output/input directory. Env: AXONNIC_MODELS_DIR."""
    default = _PROJECT_ROOT / "models"
    return _env_path("AXONNIC_MODELS_DIR", default)


def get_feature_set() -> str:
    """Feature set name for training/export. Env: AXONNIC_FEATURE_SET."""
    return _env("AXONNIC_FEATURE_SET", "primary")


def get_feature_config_path() -> Path:
    """Optional YAML path for feature set config. Env: AXONNIC_FEATURE_CONFIG_PATH."""
    default = _PROJECT_ROOT / "config" / "feature_sets.yaml"
    return _env_path("AXONNIC_FEATURE_CONFIG_PATH", default)


def get_wamp_threshold() -> float:
    """Willison amplitude threshold. Env: AXONNIC_WAMP_THRESHOLD."""
    return _env_float("AXONNIC_WAMP_THRESHOLD", 0.01)


def get_export_model() -> str | None:
    """Model name to export to ONNX (e.g. rf). Empty = best from meta. Env: AXONNIC_EXPORT_MODEL."""
    raw = os.environ.get("AXONNIC_EXPORT_MODEL")
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return None
    return raw.strip()


def get_meacs_port() -> int:
    """TCP listen port for MEACS. Env: AXONNIC_MEACS_PORT."""
    return _env_int("AXONNIC_MEACS_PORT", 45453)


def get_web_port() -> int:
    """HTTP server port (app-ts). Env: AXONNIC_WEB_PORT."""
    return _env_int("AXONNIC_WEB_PORT", 5000)


def get_capture_dir() -> Path:
    """Frame capture directory. Env: AXONNIC_CAPTURE_DIR."""
    default = _PROJECT_ROOT / "captures"
    return _env_path("AXONNIC_CAPTURE_DIR", default)


def get_handshake_timeout_sec() -> int:
    """Handshake timeout in seconds. Env: AXONNIC_HANDSHAKE_TIMEOUT_SEC."""
    return _env_int("AXONNIC_HANDSHAKE_TIMEOUT_SEC", 10)


def get_recv_size() -> int:
    """Socket recv buffer size. Env: AXONNIC_RECV_SIZE."""
    return _env_int("AXONNIC_RECV_SIZE", 8192)


def get_label_manifest_path() -> Path | None:
    """Optional path to label manifest (CSV/JSON) for NPY without per-file labels. Env: AXONNIC_LABEL_MANIFEST."""
    raw = os.environ.get("AXONNIC_LABEL_MANIFEST")
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return None
    p = Path(raw.strip())
    return p if p.is_absolute() else _PROJECT_ROOT / p


def get_default_label() -> str:
    """Default movement label for NPY files without label file/manifest. Env: AXONNIC_DEFAULT_LABEL."""
    return _env("AXONNIC_DEFAULT_LABEL", "unknown")


def get_label_min_segment_samples() -> int:
    """Minimum segment length in samples for training windows (align with app-ts label API). Env: AXONNIC_LABEL_MIN_SEGMENT_SAMPLES."""
    return _env_int("AXONNIC_LABEL_MIN_SEGMENT_SAMPLES", 256)
