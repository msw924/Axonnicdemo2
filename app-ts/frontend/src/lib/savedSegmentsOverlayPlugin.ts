import type { Plugin } from "chart.js";

export type SavedSegmentRange = { start: number; end: number };

export type SavedSegmentsOverlayOpts = {
  ranges: SavedSegmentRange[];
};

/**
 * Muted bands for already-saved manifest ranges (sample index x-axis). Drawn under datasets; pair with segmentHighlight for active selection.
 */
export const savedSegmentsOverlayPlugin: Plugin = {
  id: "savedSegmentsOverlay",
  beforeDatasetsDraw(chart) {
    const plugins = chart.options.plugins as { savedSegmentsOverlay?: SavedSegmentsOverlayOpts } | undefined;
    const opts = plugins?.savedSegmentsOverlay;
    if (!opts?.ranges?.length) return;
    const xScale = chart.scales.x;
    if (!xScale) return;
    const { ctx, chartArea } = chart;
    for (const r of opts.ranges) {
      const a = Math.min(r.start, r.end);
      const b = Math.max(r.start, r.end);
      const lo = Math.max(xScale.min as number, a);
      const hi = Math.min(xScale.max as number, b);
      if (lo > hi) continue;
      const pxLo = xScale.getPixelForValue(lo);
      const pxHi = xScale.getPixelForValue(hi);
      const left = Math.min(pxLo, pxHi);
      const right = Math.max(pxLo, pxHi);
      ctx.save();
      ctx.fillStyle = "rgba(100, 116, 139, 0.14)";
      ctx.fillRect(left, chartArea.top, Math.max(right - left, 0.5), chartArea.bottom - chartArea.top);
      ctx.restore();
    }
  },
};
