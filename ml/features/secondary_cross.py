"""
Cross-channel features: upper triangle of correlation and covariance matrices.
Only when number of channels >= 2.
"""

from __future__ import annotations

try:
    import numpy as np
    HAS_NUMPY = True
except ImportError:
    HAS_NUMPY = False


def _correlation_upper_triangle(window_2d: list[list[float]]) -> list[float]:
    """Flatten upper triangle of correlation matrix (row < col). C channels -> C(C-1)/2 values."""
    if not window_2d or len(window_2d) < 2:
        return []
    if HAS_NUMPY:
        arr = np.array(window_2d, dtype=np.float64)
        # shape (channels, time)
        if arr.shape[0] > arr.shape[1]:
            arr = arr.T
        r = np.corrcoef(arr)
        if r.ndim < 2:
            return []
        out: list[float] = []
        for i in range(r.shape[0]):
            for j in range(i + 1, r.shape[1]):
                out.append(float(r[i, j]))
        return out
    # Pure Python correlation
    C = len(window_2d)
    n = len(window_2d[0])
    if n < 2:
        return []
    means = [sum(window_2d[i]) / n for i in range(C)]
    out = []
    for i in range(C):
        for j in range(i + 1, C):
            cov = sum((window_2d[i][k] - means[i]) * (window_2d[j][k] - means[j]) for k in range(n)) / (n - 1)
            std_i = (sum((window_2d[i][k] - means[i]) ** 2 for k in range(n)) / (n - 1)) ** 0.5
            std_j = (sum((window_2d[j][k] - means[j]) ** 2 for k in range(n)) / (n - 1)) ** 0.5
            if std_i > 0 and std_j > 0:
                out.append(cov / (std_i * std_j))
            else:
                out.append(0.0)
    return out


def _covariance_upper_triangle(window_2d: list[list[float]]) -> list[float]:
    """Flatten upper triangle of covariance matrix (off-diagonal)."""
    if not window_2d or len(window_2d) < 2:
        return []
    if HAS_NUMPY:
        arr = np.array(window_2d, dtype=np.float64)
        if arr.shape[0] > arr.shape[1]:
            arr = arr.T
        cov = np.cov(arr)
        if cov.ndim < 2:
            return []
        out = []
        for i in range(cov.shape[0]):
            for j in range(i + 1, cov.shape[1]):
                out.append(float(cov[i, j]))
        return out
    C = len(window_2d)
    n = len(window_2d[0])
    if n < 2:
        return []
    means = [sum(window_2d[i]) / n for i in range(C)]
    out = []
    for i in range(C):
        for j in range(i + 1, C):
            c = sum((window_2d[i][k] - means[i]) * (window_2d[j][k] - means[j]) for k in range(n)) / (n - 1)
            out.append(c)
    return out


def extract_secondary_cross(window_2d: list[list[float]]) -> list[float]:
    """Correlation upper triangle then covariance upper triangle. Empty if C < 2."""
    corr = _correlation_upper_triangle(window_2d)
    cov = _covariance_upper_triangle(window_2d)
    return corr + cov


def secondary_cross_feature_names(num_channels: int) -> list[str]:
    """Names for cross features: corr_0_1, corr_0_2, ..., cov_0_1, ..."""
    if num_channels < 2:
        return []
    names = []
    for i in range(num_channels):
        for j in range(i + 1, num_channels):
            names.append(f"corr_ch{i}_ch{j}")
    for i in range(num_channels):
        for j in range(i + 1, num_channels):
            names.append(f"cov_ch{i}_ch{j}")
    return names
