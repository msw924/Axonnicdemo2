"""
Secondary time-domain features per channel: ZCR, WL, SSC, IAV, WAMP, DV, log detector.
"""

from __future__ import annotations

import math

# Small constant for log detector to avoid log(0)
LOG_EPS = 1e-12

SUFFIXES = ["zcr", "wl", "ssc", "iav", "wamp", "dv", "log_detector"]


def _zcr(ch: list[float]) -> float:
    """Zero-crossing rate: fraction of sign changes in consecutive samples."""
    n = len(ch)
    if n < 2:
        return 0.0
    count = sum(1 for i in range(1, n) if (ch[i] >= 0) != (ch[i - 1] >= 0))
    return count / (n - 1)


def _wl(ch: list[float]) -> float:
    """Waveform length: sum of |x_{i+1} - x_i|, optionally /n. We return sum (scale preserved)."""
    if len(ch) < 2:
        return 0.0
    return sum(abs(ch[i] - ch[i - 1]) for i in range(1, len(ch)))


def _ssc(ch: list[float], threshold: float = 0.0) -> float:
    """Slope sign changes: count of sign changes in (x_i - x_{i-1})."""
    n = len(ch)
    if n < 3:
        return 0.0
    count = 0
    for i in range(2, n):
        d1 = ch[i - 1] - ch[i - 2]
        d2 = ch[i] - ch[i - 1]
        if (d2 > threshold and d1 < -threshold) or (d2 < -threshold and d1 > threshold):
            count += 1
    return float(count)


def _iav(ch: list[float]) -> float:
    """Integral absolute value: (1/n) * sum(|x_i|)."""
    if not ch:
        return 0.0
    return sum(abs(x) for x in ch) / len(ch)


def _wamp(ch: list[float], threshold: float) -> float:
    """Willison amplitude: count of |x_i - x_{i+1}| > threshold."""
    if len(ch) < 2 or threshold <= 0:
        return 0.0
    return sum(1 for i in range(len(ch) - 1) if abs(ch[i] - ch[i + 1]) > threshold)


def _dv(ch: list[float]) -> float:
    """Difference variance: variance of first difference."""
    n = len(ch)
    if n < 2:
        return 0.0
    diffs = [ch[i] - ch[i - 1] for i in range(1, n)]
    mean_d = sum(diffs) / len(diffs)
    return sum((d - mean_d) ** 2 for d in diffs) / len(diffs)


def _log_detector(ch: list[float], eps: float = LOG_EPS) -> float:
    """Log detector: exp(mean(log(|x| + eps)))."""
    if not ch:
        return 0.0
    return math.exp(sum(math.log(abs(x) + eps) for x in ch) / len(ch))


def extract_secondary_time(
    window_2d: list[list[float]],
    *,
    wamp_threshold: float = 0.01,
) -> list[float]:
    """Extract time-domain secondary features for each channel. Order: zcr, wl, ssc, iav, wamp, dv, log_detector."""
    out: list[float] = []
    for ch in window_2d:
        if not ch:
            continue
        out.append(_zcr(ch))
        out.append(_wl(ch))
        out.append(_ssc(ch))
        out.append(_iav(ch))
        out.append(_wamp(ch, wamp_threshold))
        out.append(_dv(ch))
        out.append(_log_detector(ch))
    return out


def secondary_time_feature_names(num_channels: int) -> list[str]:
    """Return feature names for secondary time set."""
    names: list[str] = []
    for c in range(num_channels):
        for suf in SUFFIXES:
            names.append(f"ch{c}_{suf}")
    return names
