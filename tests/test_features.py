"""
Unit tests for feature pipeline: primary, primary+time length, secondary_time non-constant, frequency length.
"""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def _synthetic_window_2d(num_channels: int = 2, length: int = 256) -> list[list[float]]:
    """Synthetic window: channel 0 linear, channel 1 sinusoidal for non-constant secondary features."""
    import math
    ch0 = [i / length for i in range(length)]
    ch1 = [math.sin(2 * math.pi * i / 32) for i in range(length)]
    return [ch0, ch1][:num_channels]


def test_primary_length():
    """Primary-only: 2 channels -> 4*2 = 8 features."""
    from ml.features import extract_features
    os.environ.pop("AXONNIC_FEATURE_SET", None)
    w = _synthetic_window_2d(2, 256)
    feats = extract_features(w, feature_set="primary")
    assert len(feats) == 8, f"expected 8 primary features, got {len(feats)}"


def test_primary_plus_time_length():
    """primary+time: 2 ch -> 8 + 2*7 = 22 features."""
    from ml.features import extract_features
    w = _synthetic_window_2d(2, 256)
    feats = extract_features(w, feature_set="primary+time")
    # primary: 4*2=8, time: 7*2=14 (zcr,wl,ssc,iav,wamp,dv,log_detector)
    assert len(feats) == 8 + 14, f"expected 22, got {len(feats)}"


def test_secondary_time_non_constant():
    """Secondary time-domain features differ for non-constant input."""
    from ml.features.secondary_time import extract_secondary_time
    w_const = [[0.5] * 256, [0.5] * 256]
    w_var = _synthetic_window_2d(2, 256)
    feats_const = extract_secondary_time(w_const)
    feats_var = extract_secondary_time(w_var)
    assert feats_const != feats_var, "secondary_time should differ for constant vs varying signal"
    # ZCR for constant should be 0; second channel is sine so its ZCR (index 7) should be > 0
    assert feats_var[7] > 0, "ZCR of sine channel should be positive"


def test_secondary_frequency_length():
    """Frequency features exist and have expected length (3 + num_bands per channel)."""
    from ml.features.secondary_frequency import extract_secondary_frequency
    w = _synthetic_window_2d(2, 256)
    band_edges = [0.0, 0.33, 0.66, 1.0]
    feats = extract_secondary_frequency(w, band_edges=band_edges)
    # 2 ch * (3 + 3 bands) = 12
    assert len(feats) == 2 * (3 + 3), f"expected 12 frequency features, got {len(feats)}"


def test_registry_list_sets():
    """Registry lists known feature sets."""
    from ml.features.registry import list_feature_sets
    sets = list_feature_sets()
    assert "primary" in sets
    assert "full" in sets


def test_full_feature_length():
    """Full set: primary + time + freq + cross. 2 ch -> 8 + 14 + 12 + 2 = 36 (cross: corr 1, cov 1)."""
    from ml.features import extract_features
    w = _synthetic_window_2d(2, 256)
    feats = extract_features(w, feature_set="full")
    # primary 8 + time 14 + freq 12 + cross: 2*(2-1)/2 = 1 corr + 1 cov -> 2
    assert len(feats) >= 8 + 14 + 12 + 2, f"expected at least 36, got {len(feats)}"


if __name__ == "__main__":
    test_primary_length()
    test_primary_plus_time_length()
    test_secondary_time_non_constant()
    test_secondary_frequency_length()
    test_registry_list_sets()
    test_full_feature_length()
    print("All feature tests passed.")
