"""
Feature set registry: named sets (primary, primary+time, primary+time+freq, full) with optional config.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from config.env import get_feature_config_path, get_wamp_threshold
from ml.features.primary import extract_primary, primary_feature_names
from ml.features.secondary_time import (
    extract_secondary_time,
    secondary_time_feature_names,
)
from ml.features.secondary_frequency import (
    extract_secondary_frequency,
    secondary_frequency_feature_names,
)
from ml.features.secondary_cross import (
    extract_secondary_cross,
    secondary_cross_feature_names,
)

# Default band edges as fractions of Nyquist (3 bands); overridden by YAML
_DEFAULT_BAND_EDGES = [0.0, 1.0 / 3.0, 2.0 / 3.0, 1.0]


def _num_channels(window_2d: list[list[float]]) -> int:
    return sum(1 for ch in window_2d if ch)


def _get_config() -> dict[str, Any]:
    """Load config from feature_sets YAML (path from config.env) and wamp from config.env."""
    config_path = get_feature_config_path()
    config: dict[str, Any] = {
        "wamp_threshold": get_wamp_threshold(),
        "band_edges": _DEFAULT_BAND_EDGES,
    }
    if config_path.is_file():
        try:
            import yaml
            with open(config_path) as f:
                data = yaml.safe_load(f)
            if isinstance(data, dict):
                if "wamp_threshold" in data:
                    config["wamp_threshold"] = float(data["wamp_threshold"])
                if "band_edges" in data:
                    config["band_edges"] = list(data["band_edges"])
        except ImportError:
            pass
        except Exception:
            pass
    return config


def _make_extractor(set_name: str):
    """Return a callable window_2d -> list[float] for the given set name."""
    cfg = _get_config()
    wamp_threshold = cfg["wamp_threshold"]
    band_edges = cfg["band_edges"]
    num_bands = len(band_edges) - 1 if band_edges else 0

    def extract(window_2d: list[list[float]]) -> list[float]:
        out: list[float] = []
        out.extend(extract_primary(window_2d))
        if set_name in ("primary+time", "primary+time+freq", "full"):
            out.extend(extract_secondary_time(window_2d, wamp_threshold=wamp_threshold))
        if set_name in ("primary+time+freq", "full"):
            out.extend(extract_secondary_frequency(window_2d, band_edges=band_edges))
        if set_name == "full":
            out.extend(extract_secondary_cross(window_2d))
        return out

    return extract


def _feature_names_for_set(set_name: str, num_channels: int) -> list[str]:
    """Return ordered feature names for the set and channel count."""
    cfg = _get_config()
    num_bands = len(cfg["band_edges"]) - 1 if cfg["band_edges"] else 0
    names: list[str] = []
    names.extend(primary_feature_names(num_channels))
    if set_name in ("primary+time", "primary+time+freq", "full"):
        names.extend(secondary_time_feature_names(num_channels))
    if set_name in ("primary+time+freq", "full"):
        names.extend(secondary_frequency_feature_names(num_channels, num_bands=max(1, num_bands)))
    if set_name == "full":
        names.extend(secondary_cross_feature_names(num_channels))
    return names


def list_feature_sets() -> list[str]:
    return ["primary", "primary+time", "primary+time+freq", "full"]


def get_extractor(feature_set: str):
    """
    Return extractor callable (window_2d -> list[float]) for the given feature set name.
    Valid names: primary, primary+time, primary+time+freq, full.
    """
    if feature_set not in list_feature_sets():
        raise ValueError(f"Unknown feature set: {feature_set}. Choose from {list_feature_sets()}")
    return _make_extractor(feature_set)


def get_feature_names(feature_set: str, num_channels: int) -> list[str]:
    """Return list of feature names for the set and channel count."""
    if feature_set not in list_feature_sets():
        raise ValueError(f"Unknown feature set: {feature_set}")
    return _feature_names_for_set(feature_set, num_channels)
