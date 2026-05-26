"""
Feature extraction package: primary, secondary time/frequency/cross, and registry.
Single entry point: extract_features(window_2d, feature_set=None).
"""

from __future__ import annotations

from config.env import get_feature_set
from ml.features.primary import extract_primary
from ml.features.registry import get_extractor, get_feature_names, list_feature_sets


def extract_features(window_2d: list[list[float]], feature_set: str | None = None) -> list[float]:
    """
    Convert a window of per-channel samples into a flat feature vector.
    feature_set: if None, uses config (AXONNIC_FEATURE_SET) or "primary".
    """
    name = feature_set or get_feature_set()
    if name != "primary":
        return get_extractor(name)(window_2d)
    return extract_primary(window_2d)


def get_feature_set_and_names(num_channels: int) -> tuple[str, list[str]]:
    """Return (current feature set name, list of feature names). For meta and reproducibility."""
    name = get_feature_set()
    if name not in list_feature_sets():
        name = "primary"
    return name, get_feature_names(name, num_channels)


def window_to_array(window_2d: list[list[float]]):
    """For PyTorch/TF: (channels, time) numpy array."""
    try:
        import numpy as np
        return np.array(window_2d, dtype=np.float32)
    except ImportError:
        return window_2d


__all__ = [
    "extract_features",
    "extract_primary",
    "get_extractor",
    "get_feature_names",
    "get_feature_set_and_names",
    "list_feature_sets",
    "window_to_array",
]
