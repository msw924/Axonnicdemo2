"""
Primary features: per-channel mean, RMS, min, max.
Vectorized with numpy for fast batch extraction during training.
Runtime (TypeScript) mirror: app-ts/src/features.ts — must stay in sync.
"""

from __future__ import annotations

import math

PRIMARY_NAMES_PER_CHANNEL = ["mean", "rms", "min", "max"]


def extract_primary(window_2d: list[list[float]]) -> list[float]:
    """
    Convert a window of per-channel samples into primary feature vector.
    Per channel: mean, RMS (std), min, max.
    Uses numpy when available for ~10x speedup; pure-Python fallback otherwise.
    """
    try:
        import numpy as np
        arr = np.asarray(window_2d, dtype=np.float32)   # (channels, samples)
        means = arr.mean(axis=1)
        rms   = arr.std(axis=1)
        mins  = arr.min(axis=1)
        maxs  = arr.max(axis=1)
        return np.stack([means, rms, mins, maxs], axis=1).ravel().tolist()
    except Exception:
        pass

    features: list[float] = []
    for ch in window_2d:
        if not ch:
            continue
        n = len(ch)
        s = sum(ch)
        mean = s / n
        var = sum((x - mean) ** 2 for x in ch) / n if n else 0.0
        rms = math.sqrt(var) if var >= 0 else 0.0
        features.extend([mean, rms, min(ch), max(ch)])
    return features


def primary_feature_names(num_channels: int) -> list[str]:
    """Return feature names for primary set given channel count."""
    names: list[str] = []
    for c in range(num_channels):
        for suf in PRIMARY_NAMES_PER_CHANNEL:
            names.append(f"ch{c}_{suf}")
    return names
