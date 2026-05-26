/**
 * Display-layer aggregation for live monitor rendering.
 * Converts full-rate EMG samples into bounded-size time bins for efficient charting.
 */

export const LIVE_PREVIEW_AGGREGATIONS = ["raw", "rms", "mav", "peak"] as const;
export type LivePreviewAggregation = (typeof LIVE_PREVIEW_AGGREGATIONS)[number];

export type LivePreviewSummaryStats = {
  meanVolts: number;
  rmsVolts: number;
  peakVolts: number;
};

export type AggregateDisplayOptions = {
  sampleRateHz: number;
  requestedBinMs: number;
  maxPointsPerChannel: number;
  aggregation: LivePreviewAggregation;
  displaySmoothBins: number;
};

export type AggregateDisplayResult = {
  channels: number[][];
  activation: number[];
  samplesPerChannel: number;
  samplesPerBin: number;
  binMsEffective: number;
  displaySampleRateHz: number;
  rawSamplesPerChannel: number;
};

const EPS = 1e-12;

function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function aggregateWindow(values: number[], start: number, end: number, mode: LivePreviewAggregation): number {
  const n = end - start;
  if (n <= 0) return 0;
  if (mode === "raw") {
    let sum = 0;
    for (let i = start; i < end; i++) sum += values[i]!;
    return sum / n;
  }
  if (mode === "peak") {
    let peak = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(values[i]!);
      if (a > peak) peak = a;
    }
    return peak;
  }
  let acc = 0;
  if (mode === "mav") {
    for (let i = start; i < end; i++) acc += Math.abs(values[i]!);
    return acc / n;
  }
  // rms
  for (let i = start; i < end; i++) {
    const v = values[i]!;
    acc += v * v;
  }
  return Math.sqrt(acc / n);
}

function movingAverage(values: number[], windowSize: number): number[] {
  const w = clampInt(windowSize, 1, 10_000);
  if (w <= 1 || values.length <= 1) return values;
  const out = new Array<number>(values.length);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    const dropIdx = i - w;
    if (dropIdx >= 0) sum -= values[dropIdx]!;
    const denom = Math.min(i + 1, w);
    out[i] = sum / denom;
  }
  return out;
}

export function computeSummaryStats(channels: number[][]): LivePreviewSummaryStats {
  let n = 0;
  let sum = 0;
  let sumSq = 0;
  let peak = 0;
  for (const channel of channels) {
    for (const v of channel) {
      n += 1;
      sum += v;
      sumSq += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
  }
  if (n <= 0) {
    return { meanVolts: 0, rmsVolts: 0, peakVolts: 0 };
  }
  return {
    meanVolts: sum / n,
    rmsVolts: Math.sqrt(sumSq / n),
    peakVolts: peak,
  };
}

export function aggregateDisplayChannels(
  channels: number[][],
  options: AggregateDisplayOptions
): AggregateDisplayResult {
  const rawSamplesPerChannel = channels[0]?.length ?? 0;
  if (rawSamplesPerChannel <= 0 || channels.length === 0) {
    return {
      channels: channels.map(() => []),
      activation: [],
      samplesPerChannel: 0,
      samplesPerBin: 1,
      binMsEffective: Math.max(1, options.requestedBinMs),
      displaySampleRateHz: Math.max(1, options.sampleRateHz),
      rawSamplesPerChannel: 0,
    };
  }

  const fs = Math.max(EPS, options.sampleRateHz);
  const maxPoints = Math.max(1, clampInt(options.maxPointsPerChannel, 1, 1_000_000));
  const requestedSamplesPerBin = Math.max(1, Math.round((Math.max(1, options.requestedBinMs) / 1000) * fs));
  const minSamplesPerBinForBudget = Math.max(1, Math.ceil(rawSamplesPerChannel / maxPoints));
  const samplesPerBin = Math.max(requestedSamplesPerBin, minSamplesPerBinForBudget);
  const pointCount = Math.ceil(rawSamplesPerChannel / samplesPerBin);

  const binned: number[][] = channels.map(() => new Array<number>(pointCount).fill(0));
  const activation = new Array<number>(pointCount).fill(0);

  for (let bin = 0; bin < pointCount; bin++) {
    const start = bin * samplesPerBin;
    const end = Math.min(rawSamplesPerChannel, start + samplesPerBin);
    for (let c = 0; c < channels.length; c++) {
      const ch = channels[c]!;
      binned[c]![bin] = aggregateWindow(ch, start, end, options.aggregation);
    }
    // Activation strip = RMS across all channel values in this bin.
    let sumSq = 0;
    let count = 0;
    for (let c = 0; c < channels.length; c++) {
      const ch = channels[c]!;
      for (let i = start; i < end; i++) {
        const v = ch[i]!;
        sumSq += v * v;
        count += 1;
      }
    }
    activation[bin] = count > 0 ? Math.sqrt(sumSq / count) : 0;
  }

  const smoothBins = clampInt(options.displaySmoothBins, 0, 1000);
  const smoothedChannels = smoothBins > 1 ? binned.map((ch) => movingAverage(ch, smoothBins)) : binned;
  const smoothedActivation = smoothBins > 1 ? movingAverage(activation, smoothBins) : activation;

  const binMsEffective = (samplesPerBin * 1000) / fs;
  const displaySampleRateHz = fs / samplesPerBin;
  return {
    channels: smoothedChannels,
    activation: smoothedActivation,
    samplesPerChannel: pointCount,
    samplesPerBin,
    binMsEffective,
    displaySampleRateHz,
    rawSamplesPerChannel,
  };
}
