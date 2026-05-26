import type { Plugin } from "chart.js";

export type SegmentHighlightOpts = {
  start: number | null;
  end: number | null;
};

/**
 * Semi-transparent band + vertical lines at selected sample indices (x-axis).
 */
export const segmentHighlightPlugin: Plugin = {
  id: "segmentHighlight",
  beforeDatasetsDraw(chart) {
    const plugins = chart.options.plugins as { segmentHighlight?: SegmentHighlightOpts } | undefined;
    const opts = plugins?.segmentHighlight;
    if (!opts || opts.start == null || opts.end == null) return;
    const xScale = chart.scales.x;
    if (!xScale) return;
    const a = Math.min(opts.start, opts.end);
    const b = Math.max(opts.start, opts.end);
    const lo = Math.max(xScale.min as number, a);
    const hi = Math.min(xScale.max as number, b);
    if (lo > hi) return;
    const { ctx, chartArea } = chart;
    const pxLo = xScale.getPixelForValue(lo);
    const pxHi = xScale.getPixelForValue(hi);
    const left = Math.min(pxLo, pxHi);
    const right = Math.max(pxLo, pxHi);
    ctx.save();
    ctx.fillStyle = "rgba(37, 99, 235, 0.12)";
    ctx.fillRect(left, chartArea.top, right - left, chartArea.bottom - chartArea.top);
    ctx.restore();
  },
  afterDatasetsDraw(chart) {
    const plugins = chart.options.plugins as { segmentHighlight?: SegmentHighlightOpts } | undefined;
    const opts = plugins?.segmentHighlight;
    if (!opts || opts.start == null || opts.end == null) return;
    const xScale = chart.scales.x;
    if (!xScale) return;
    const a = Math.min(opts.start, opts.end);
    const b = Math.max(opts.start, opts.end);
    const lo = Math.max(xScale.min as number, a);
    const hi = Math.min(xScale.max as number, b);
    if (lo > hi) return;
    const { ctx, chartArea } = chart;
    const pxLo = xScale.getPixelForValue(lo);
    const pxHi = xScale.getPixelForValue(hi);
    ctx.save();
    ctx.strokeStyle = "rgba(37, 99, 235, 0.9)";
    ctx.lineWidth = 1;
    const drawV = (x: number) => {
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
    };
    drawV(pxLo);
    if (Math.abs(pxHi - pxLo) > 0.75) drawV(pxHi);
    ctx.restore();
  },
};
