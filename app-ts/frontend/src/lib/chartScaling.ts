/**
 * Chart Y-range computation, padding, vertical gain, and sample-window slicing.
 */

import type { LogScaleMode } from "@/lib/signalTransform";

export const Y_RANGE_MODES = [
  "globalSymmetric",
  "globalMinMax",
  "globalPeakToPeak",
  "perChannelAuto",
] as const;

export type YRangeMode = (typeof Y_RANGE_MODES)[number];

/** User-facing vertical zoom; 1× matches the former 0.5 internal gain (default view). */
export const VERTICAL_ZOOM_MIN = 0.1;
export const VERTICAL_ZOOM_MAX = 10;

/** Internal Chart.js gain for 1× zoom (half-span multiplier). */
export const VERTICAL_ZOOM_BASE_GAIN = 0.5;

export interface ChartScalingState {
  logScaleMode: LogScaleMode;
  yRangeMode: YRangeMode;
  /** Extra headroom as % of half-span after base range (0–20 typical). */
  rangePaddingPct: number;
  /**
   * Vertical zoom factor (linear multiplier on amplitude view).
   * 1× = previous default “half” gain; range typically {@link VERTICAL_ZOOM_MIN}–{@link VERTICAL_ZOOM_MAX}.
   */
  verticalZoom: number;
  /** Inclusive; null = 0 */
  sampleWindowMin: number | null;
  /** Inclusive; null = N-1 */
  sampleWindowMax: number | null;
}

export const DEFAULT_CHART_SCALING: ChartScalingState = {
  logScaleMode: "none",
  yRangeMode: "globalSymmetric",
  rangePaddingPct: 2,
  verticalZoom: 1,
  sampleWindowMin: null,
  sampleWindowMax: null,
};

const EPS = 1e-12;

export function clampVerticalZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(VERTICAL_ZOOM_MAX, Math.max(VERTICAL_ZOOM_MIN, zoom));
}

/** Maps UI zoom to internal half-span gain (same convention as legacy `verticalGain`). */
export function effectiveVerticalGain(verticalZoom: number): number {
  const z = clampVerticalZoom(verticalZoom);
  const g = VERTICAL_ZOOM_BASE_GAIN * z;
  return g > EPS ? g : VERTICAL_ZOOM_BASE_GAIN * VERTICAL_ZOOM_MIN;
}

/** Logarithmic slider position 0–1000 ↔ zoom 0.1–10. */
export function verticalZoomToSlider1000(zoom: number): number {
  const z = clampVerticalZoom(zoom);
  const logMin = Math.log10(VERTICAL_ZOOM_MIN);
  const logMax = Math.log10(VERTICAL_ZOOM_MAX);
  const logZ = Math.log10(z);
  return Math.round(((logZ - logMin) / (logMax - logMin)) * 1000);
}

export function slider1000ToVerticalZoom(slider1000: number): number {
  const t = Math.min(1000, Math.max(0, slider1000)) / 1000;
  const logMin = Math.log10(VERTICAL_ZOOM_MIN);
  const logMax = Math.log10(VERTICAL_ZOOM_MAX);
  const logZ = logMin + t * (logMax - logMin);
  return clampVerticalZoom(Math.pow(10, logZ));
}

/** Slider position 0–100 (percent) for placing axis ticks under a log-spaced range control. */
export function verticalZoomToSliderPercent(zoom: number): number {
  return verticalZoomToSlider1000(zoom) / 10;
}

/** Standard decade-style tick labels for the vertical zoom slider (log-spaced). */
export const VERTICAL_ZOOM_SLIDER_TICKS: readonly { zoom: number; label: string }[] = [
  { zoom: 0.1, label: "0.1×" },
  { zoom: 0.5, label: "0.5×" },
  { zoom: 1, label: "1×" },
  { zoom: 2, label: "2×" },
  { zoom: 5, label: "5×" },
  { zoom: 10, label: "10×" },
];

/** Short label for the current zoom (e.g. 1×, 2.5×). */
export function formatVerticalZoomLabel(zoom: number): string {
  const z = clampVerticalZoom(zoom);
  if (z >= 9.995) return "10×";
  if (z <= 0.1005) return "0.1×";
  const rounded = z < 1 ? Math.round(z * 100) / 100 : Math.round(z * 10) / 10;
  const s = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  return `${s}×`;
}

export type YRangeResult =
  | { mode: "fixed"; min: number; max: number }
  | { mode: "perChannelAuto" };

/**
 * Base [ymin, ymax] before padding and gain (not used for perChannelAuto).
 */
export function computeBaseYRange(
  channels: number[][],
  mode: YRangeMode
): YRangeResult {
  if (mode === "perChannelAuto") {
    return { mode: "perChannelAuto" };
  }
  let total = 0;
  for (const ch of channels) total += ch.length;
  if (total === 0) {
    return { mode: "fixed", min: -1, max: 1 };
  }

  if (mode === "globalSymmetric") {
    let maxAbs = 0;
    for (const ch of channels) {
      for (const v of ch) {
        const a = Math.abs(v);
        if (a > maxAbs) maxAbs = a;
      }
    }
    if (maxAbs < EPS) maxAbs = 1;
    return { mode: "fixed", min: -maxAbs, max: maxAbs };
  }

  if (mode === "globalMinMax") {
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const ch of channels) {
      for (const v of ch) {
        if (v < yMin) yMin = v;
        if (v > yMax) yMax = v;
      }
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
      return { mode: "fixed", min: -1, max: 1 };
    }
    if (Math.abs(yMax - yMin) < EPS) {
      const c = yMin;
      return { mode: "fixed", min: c - 1, max: c + 1 };
    }
    return { mode: "fixed", min: yMin, max: yMax };
  }

  // globalPeakToPeak: S = max_c (max-min per channel), symmetric around 0
  let maxSwing = 0;
  for (const ch of channels) {
    if (ch.length === 0) continue;
    let cmin = Infinity;
    let cmax = -Infinity;
    for (const v of ch) {
      if (v < cmin) cmin = v;
      if (v > cmax) cmax = v;
    }
    const swing = cmax - cmin;
    if (swing > maxSwing) maxSwing = swing;
  }
  if (maxSwing < EPS) maxSwing = 2;
  const half = maxSwing / 2;
  return { mode: "fixed", min: -half, max: half };
}

export function applyPaddingAndGain(
  ymin: number,
  ymax: number,
  rangePaddingPct: number,
  verticalGain: number
): { min: number; max: number } {
  let y0 = ymin;
  let y1 = ymax;
  const half = (y1 - y0) / 2;
  const pad = half * (Math.max(0, rangePaddingPct) / 100);
  y0 -= pad;
  y1 += pad;

  const center = (y0 + y1) / 2;
  let halfSpan = (y1 - y0) / 2;
  const g = verticalGain > EPS ? verticalGain : 1;
  halfSpan *= g;
  return { min: center - halfSpan, max: center + halfSpan };
}

export function resolveYRange(
  channels: number[][],
  scaling: Pick<ChartScalingState, "yRangeMode" | "rangePaddingPct" | "verticalZoom">
): YRangeResult {
  const base = computeBaseYRange(channels, scaling.yRangeMode);
  if (base.mode === "perChannelAuto") return base;
  const { min, max } = applyPaddingAndGain(
    base.min,
    base.max,
    scaling.rangePaddingPct,
    effectiveVerticalGain(scaling.verticalZoom)
  );
  return { mode: "fixed", min, max };
}

/**
 * Per-channel Y range for "per-channel auto" mode: min/max of that channel's samples,
 * then range padding and vertical gain (same as global modes).
 */
export function resolvePerChannelAutoYRange(
  channel: number[],
  rangePaddingPct: number,
  verticalZoom: number
): { min: number; max: number } {
  const base = computeBaseYRange([channel], "globalMinMax");
  if (base.mode !== "fixed") {
    return { min: -1, max: 1 };
  }
  return applyPaddingAndGain(
    base.min,
    base.max,
    rangePaddingPct,
    effectiveVerticalGain(verticalZoom)
  );
}

/** Inclusive slice indices clamped to [0, n-1]. */
export function resolveSampleWindow(
  nSamples: number,
  sampleWindowMin: number | null,
  sampleWindowMax: number | null
): { start: number; end: number } {
  const last = Math.max(0, nSamples - 1);
  let start = sampleWindowMin ?? 0;
  let end = sampleWindowMax ?? last;
  start = Math.max(0, Math.min(last, Math.floor(start)));
  end = Math.max(0, Math.min(last, Math.floor(end)));
  if (end < start) [start, end] = [end, start];
  return { start, end };
}

export function sliceChannelsWindow(
  channels: number[][],
  start: number,
  end: number
): number[][] {
  return channels.map((ch) => ch.slice(start, end + 1));
}
