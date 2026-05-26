"""
Secondary frequency-domain features per channel: centroid, spread, entropy, band powers.
Bands as fractions of Nyquist so sample-rate agnostic.
"""

from __future__ import annotations

import math

try:
    import numpy as np
    HAS_NUMPY = True
except ImportError:
    HAS_NUMPY = False

FREQ_SUFFIXES = ["centroid", "spread", "entropy", "band_power"]


def _fft_magnitude(ch: list[float]) -> tuple[list[float], list[float]]:
    """Return (freq_bins 0..0.5 Nyquist as indices, magnitude). Pure Python fallback if no numpy."""
    n = len(ch)
    if n < 2:
        return [], []
    if HAS_NUMPY:
        arr = np.array(ch, dtype=np.float64)
        fft = np.fft.rfft(arr)
        mag = np.abs(fft).tolist()
        # freqs: 0, 1/n, 2/n, ... up to 0.5 (Nyquist)
        freqs = [k / n for k in range(len(mag))]
        return freqs, mag
    # Pure Python DFT for real signal (slow, for testing only)
    freqs = []
    mag = []
    n_fft = n
    for k in range(n_fft // 2 + 1):
        freqs.append(k / n_fft)
        re = sum(ch[i] * math.cos(2 * math.pi * k * i / n_fft) for i in range(n_fft))
        im = sum(ch[i] * math.sin(-2 * math.pi * k * i / n_fft) for i in range(n_fft))
        mag.append(math.sqrt(re * re + im * im))
    return freqs, mag


def _spectral_centroid(freqs: list[float], mag: list[float]) -> float:
    """Mean frequency: sum(f_k * P_k) / sum(P_k)."""
    if not freqs or not mag or sum(mag) == 0:
        return 0.0
    total_p = sum(mag)
    return sum(f * p for f, p in zip(freqs, mag)) / total_p


def _spectral_spread(freqs: list[float], mag: list[float], centroid: float) -> float:
    """Std of frequency weighted by power."""
    if not freqs or not mag or sum(mag) == 0:
        return 0.0
    total_p = sum(mag)
    var = sum(p * (f - centroid) ** 2 for f, p in zip(freqs, mag)) / total_p
    return math.sqrt(max(0.0, var))


def _spectral_entropy(mag: list[float]) -> float:
    """-sum(p_k * log(p_k)), p_k = P_k / sum(P_j)."""
    if not mag:
        return 0.0
    total = sum(mag)
    if total <= 0:
        return 0.0
    eps = 1e-12
    ent = 0.0
    for p in mag:
        pk = p / total
        if pk > eps:
            ent -= pk * math.log(pk)
    return ent


def _band_powers(freqs: list[float], mag: list[float], band_edges: list[float]) -> list[float]:
    """Energy in each band. band_edges are fractions of Nyquist (0 to 1)."""
    if not freqs or not mag:
        return [0.0] * max(0, len(band_edges) - 1)
    n_bands = len(band_edges) - 1
    out = [0.0] * n_bands
    for f, p in zip(freqs, mag):
        power = p * p
        for b in range(n_bands):
            if band_edges[b] <= f < band_edges[b + 1]:
                out[b] += power
                break
    return out


def extract_secondary_frequency(
    window_2d: list[list[float]],
    *,
    band_edges: list[float] | None = None,
) -> list[float]:
    """
    Extract frequency-domain features per channel: centroid, spread, entropy, then band powers.
    band_edges: fractions of Nyquist, e.g. [0, 0.25, 0.5, 1.0] for 3 bands. Default [0, 0.33, 0.66, 1.0].
    """
    if band_edges is None:
        band_edges = [0.0, 1.0 / 3.0, 2.0 / 3.0, 1.0]
    out: list[float] = []
    for ch in window_2d:
        if not ch:
            continue
        freqs, mag = _fft_magnitude(ch)
        if not freqs:
            out.extend([0.0, 0.0, 0.0])
            out.extend([0.0] * (len(band_edges) - 1))
            continue
        cent = _spectral_centroid(freqs, mag)
        out.append(cent)
        out.append(_spectral_spread(freqs, mag, cent))
        out.append(_spectral_entropy(mag))
        out.extend(_band_powers(freqs, mag, band_edges))
    return out


def secondary_frequency_feature_names(
    num_channels: int,
    num_bands: int = 3,
) -> list[str]:
    """Return feature names for secondary frequency set (3 fixed + num_bands band powers per channel)."""
    names: list[str] = []
    for c in range(num_channels):
        names.append(f"ch{c}_centroid")
        names.append(f"ch{c}_spread")
        names.append(f"ch{c}_entropy")
        for b in range(num_bands):
            names.append(f"ch{c}_band{b}")
    return names
