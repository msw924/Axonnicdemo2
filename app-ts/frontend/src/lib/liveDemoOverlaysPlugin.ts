import type { Plugin } from "chart.js";

export type LiveDemoOverlayPluginOpts = {
  enabled: boolean;
  sampleRateHz: number;
  pulseSec: { startSec: number; endSec: number } | null | undefined;
  nominalWindows: { label?: string; startSec: number; endSec: number }[];
  startMarkers?: { label?: string; startSec: number; source?: "manual" | "derived" }[];
};

/**
 * Legacy per-chart overlay (disabled when using LiveDemoStackOverlay).
 * X axis is in sample indices; seconds are converted via sampleRateHz.
 */
export const liveDemoOverlaysPlugin: Plugin = {
  id: "liveDemoOverlays",
  afterDatasetsDraw(chart) {
    const plugins = chart.options.plugins as
      | { liveDemoOverlays?: LiveDemoOverlayPluginOpts }
      | undefined;
    const opts = plugins?.liveDemoOverlays;
    if (!opts?.enabled || opts.sampleRateHz <= 0) return;
    const fs = opts.sampleRateHz;
    const xScale = chart.scales.x;
    if (!xScale) return;
    const { ctx, chartArea } = chart;
    const xmin = xScale.min as number;
    const xmax = xScale.max as number;
    ctx.save();
    const starts = opts.startMarkers ?? opts.nominalWindows ?? [];
    ctx.strokeStyle = "rgba(100, 100, 100, 0.85)";
    ctx.lineWidth = 1;
    for (const marker of starts) {
      const samp = marker.startSec * fs;
      if (samp < xmin || samp > xmax) continue;
      const x = xScale.getPixelForValue(samp);
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
    }
    const p = opts.pulseSec;
    if (p) {
      ctx.strokeStyle = "rgba(220, 70, 10, 0.95)";
      ctx.lineWidth = 1.5;
      for (const sec of [p.startSec, p.endSec]) {
        const samp = sec * fs;
        if (samp < xmin || samp > xmax) continue;
        const x = xScale.getPixelForValue(samp);
        ctx.beginPath();
        ctx.moveTo(x, chartArea.top);
        ctx.lineTo(x, chartArea.bottom);
        ctx.stroke();
      }
    }
    ctx.restore();
  },
};
