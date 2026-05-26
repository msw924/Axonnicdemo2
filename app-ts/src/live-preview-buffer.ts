/**
 * Rolling per-channel buffers for live Monitor preview (same volts as decodeFrame / MATLAB ADC path).
 */

import { config } from "./config.js";
import { CHANNEL_COUNT, SAMPLE_RATE_HZ } from "./meacs-decode.js";
import {
  aggregateDisplayChannels,
  computeSummaryStats,
  LIVE_PREVIEW_AGGREGATIONS,
  type LivePreviewAggregation,
  type LivePreviewSummaryStats,
} from "./live-preview-aggregate.js";

const rings: number[][] = Array.from({ length: CHANNEL_COUNT }, () => []);
const auxRing: number[] = [];

export function appendLivePreviewChannels(channels: number[][], aux?: number[]): void {
  const n = channels[0]?.length ?? 0;
  if (n === 0) return;
  const maxR = config.livePreviewMaxSamples;
  for (let t = 0; t < n; t++) {
    for (let c = 0; c < CHANNEL_COUNT; c++) {
      const row = rings[c]!;
      row.push(channels[c]?.[t] ?? 0);
    }
    if (aux !== undefined) {
      auxRing.push(aux[t] ?? 0);
    }
  }
  for (const row of rings) {
    if (row.length > maxR) row.splice(0, row.length - maxR);
  }
  if (auxRing.length > maxR) auxRing.splice(0, auxRing.length - maxR);
}

export function clearLivePreview(): void {
  for (const r of rings) r.length = 0;
  auxRing.length = 0;
}

export type LivePreviewSnapshot = {
  requestedHistorySec: number;
  /** Full-rate source stream sample rate from decode path. */
  sampleRateHz: number;
  /** Effective display rate after binning/adaptive coarsening. */
  displaySampleRateHz: number;
  channelCount: number;
  targetSamplesPerChannel: number;
  windowFillRatio: number;
  windowReady: boolean;
  samplesPerChannel: number;
  rawSamplesPerChannel: number;
  historySec: number;
  binMsRequested: number;
  binMsEffective: number;
  aggregation: LivePreviewAggregation;
  displaySmoothBins: number;
  downsampled: boolean;
  /** Volts RTI after per-frame DC removal (same as TCP decode). */
  channels: number[][];
  /** AUX channel, normalised 0–1, binned to the same display rate as EMG. */
  auxChannel: number[];
  /** RMS across all channels per display bin (volts). */
  activation: number[];
  /** Window-level stats in volts (for quick sanity checks in UI). */
  stats: LivePreviewSummaryStats;
};

export type LivePreviewSnapshotRequest = {
  maxSamplesPerChannel?: number;
  historySec?: number;
  binMs?: number;
  aggregation?: string;
  displaySmoothBins?: number;
  maxPointsPerChannel?: number;
};

function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseAggregation(raw?: string): LivePreviewAggregation {
  if (!raw) return config.livePreviewAggregation;
  if ((LIVE_PREVIEW_AGGREGATIONS as readonly string[]).includes(raw)) {
    return raw as LivePreviewAggregation;
  }
  return config.livePreviewAggregation;
}

export function getLivePreviewSnapshot(request: LivePreviewSnapshotRequest = {}): LivePreviewSnapshot {
  const requestedHistorySec = Number.isFinite(request.historySec)
    ? Number(request.historySec)
    : config.livePreviewHistorySec;
  const historySamples = clampInt(
    Math.round(Math.max(1, requestedHistorySec) * SAMPLE_RATE_HZ),
    1,
    config.livePreviewMaxSamples
  );
  const requestedMaxSamples = Number.isFinite(request.maxSamplesPerChannel)
    ? Math.max(1, Math.round(Number(request.maxSamplesPerChannel)))
    : historySamples;
  const cap = Math.max(1, Math.min(requestedMaxSamples, historySamples, config.livePreviewMaxSamples));
  const out: number[][] = [];
  let len = 0;
  for (let c = 0; c < CHANNEL_COUNT; c++) {
    const row = rings[c]!;
    const slice = row.length <= cap ? row.slice() : row.slice(row.length - cap);
    out.push(slice);
    len = Math.max(len, slice.length);
  }
  const aggregation = parseAggregation(request.aggregation);
  const requestedBinMs = Number.isFinite(request.binMs) ? Number(request.binMs) : config.livePreviewBinMs;
  const requestedSmoothBins = Number.isFinite(request.displaySmoothBins)
    ? Number(request.displaySmoothBins)
    : config.livePreviewDisplaySmoothBins;
  const maxPoints = Number.isFinite(request.maxPointsPerChannel)
    ? Number(request.maxPointsPerChannel)
    : config.livePreviewDisplayPoints;
  const display = aggregateDisplayChannels(out, {
    sampleRateHz: SAMPLE_RATE_HZ,
    requestedBinMs,
    maxPointsPerChannel: maxPoints,
    aggregation,
    displaySmoothBins: requestedSmoothBins,
  });

  // Bin AUX with the same parameters so its x-axis aligns with the EMG display.
  const auxSlice = auxRing.length <= cap ? auxRing.slice() : auxRing.slice(auxRing.length - cap);
  const auxDisplay = aggregateDisplayChannels([auxSlice], {
    sampleRateHz: SAMPLE_RATE_HZ,
    requestedBinMs,
    maxPointsPerChannel: maxPoints,
    aggregation: "raw",
    displaySmoothBins: requestedSmoothBins,
  });
  const auxChannel = auxDisplay.channels[0] ?? [];

  const stats = computeSummaryStats(out);
  const targetSamplesPerChannel = Math.max(1, Math.ceil(historySamples / display.samplesPerBin));
  const windowFillRatio = Math.max(0, Math.min(1, len / historySamples));
  return {
    requestedHistorySec: historySamples / SAMPLE_RATE_HZ,
    sampleRateHz: SAMPLE_RATE_HZ,
    displaySampleRateHz: display.displaySampleRateHz,
    channelCount: CHANNEL_COUNT,
    targetSamplesPerChannel,
    windowFillRatio,
    windowReady: len >= historySamples,
    samplesPerChannel: display.samplesPerChannel,
    rawSamplesPerChannel: len,
    historySec: len / SAMPLE_RATE_HZ,
    binMsRequested: Math.max(1, requestedBinMs),
    binMsEffective: display.binMsEffective,
    aggregation,
    displaySmoothBins: Math.max(0, Math.round(requestedSmoothBins)),
    downsampled: display.samplesPerChannel < len,
    channels: display.channels,
    auxChannel,
    activation: display.activation,
    stats,
  };
}

/**
 * Returns the most recent `durationMs` milliseconds of raw samples from the ring buffer.
 * Each entry in the returned array is one channel; rows are time-ordered samples.
 * Returns whatever is available if the buffer contains fewer samples than requested.
 */
export function getRawSamples(durationMs: number): number[][] {
  const nSamples = Math.round((Math.max(0, durationMs) / 1000) * SAMPLE_RATE_HZ);
  const out: number[][] = [];
  for (let c = 0; c < CHANNEL_COUNT; c++) {
    const row = rings[c]!;
    const slice = row.length <= nSamples ? row.slice() : row.slice(row.length - nSamples);
    out.push(slice);
  }
  return out;
}

export { SAMPLE_RATE_HZ, CHANNEL_COUNT };
