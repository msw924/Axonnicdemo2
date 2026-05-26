import test from "node:test";
import assert from "node:assert/strict";
import { aggregateDisplayChannels, computeSummaryStats } from "./live-preview-aggregate.js";

test("computeSummaryStats returns zeros for empty input", () => {
  const stats = computeSummaryStats([[]]);
  assert.equal(stats.meanVolts, 0);
  assert.equal(stats.rmsVolts, 0);
  assert.equal(stats.peakVolts, 0);
});

test("computeSummaryStats computes mean/rms/peak across channels", () => {
  const stats = computeSummaryStats([
    [1, -1],
    [2, -2],
  ]);
  assert.equal(stats.meanVolts, 0);
  assert.equal(stats.rmsVolts, Math.sqrt((1 + 1 + 4 + 4) / 4));
  assert.equal(stats.peakVolts, 2);
});

test("aggregateDisplayChannels does RMS binning and respects point budget", () => {
  const channel = Array.from({ length: 1000 }, (_, i) => Math.sin((i / 1000) * Math.PI * 10));
  const out = aggregateDisplayChannels([channel], {
    sampleRateHz: 1000,
    requestedBinMs: 5,
    maxPointsPerChannel: 100,
    aggregation: "rms",
    displaySmoothBins: 0,
  });
  assert.ok(out.samplesPerChannel <= 100);
  assert.ok(out.binMsEffective >= 5);
  assert.equal(out.channels.length, 1);
  assert.equal(out.channels[0]!.length, out.samplesPerChannel);
  assert.equal(out.activation.length, out.samplesPerChannel);
});

test("aggregateDisplayChannels applies optional moving average smoothing", () => {
  const outNoSmooth = aggregateDisplayChannels([[0, 10, 0, 10, 0, 10]], {
    sampleRateHz: 1000,
    requestedBinMs: 1,
    maxPointsPerChannel: 10,
    aggregation: "peak",
    displaySmoothBins: 0,
  });
  const outSmooth = aggregateDisplayChannels([[0, 10, 0, 10, 0, 10]], {
    sampleRateHz: 1000,
    requestedBinMs: 1,
    maxPointsPerChannel: 10,
    aggregation: "peak",
    displaySmoothBins: 3,
  });
  assert.equal(outNoSmooth.samplesPerChannel, outSmooth.samplesPerChannel);
  assert.notDeepEqual(outNoSmooth.channels[0], outSmooth.channels[0]);
});

test("aggregateDisplayChannels raw mode keeps signed values", () => {
  const out = aggregateDisplayChannels([[-2, -1, 0, 1, 2]], {
    sampleRateHz: 1000,
    requestedBinMs: 1,
    maxPointsPerChannel: 10,
    aggregation: "raw",
    displaySmoothBins: 0,
  });
  assert.deepEqual(out.channels[0], [-2, -1, 0, 1, 2]);
});

test("aggregateDisplayChannels raw mode averages signed bins", () => {
  const out = aggregateDisplayChannels([[1, -1, 1, -1]], {
    sampleRateHz: 1000,
    requestedBinMs: 1,
    maxPointsPerChannel: 2,
    aggregation: "raw",
    displaySmoothBins: 0,
  });
  assert.equal(out.samplesPerChannel, 2);
  assert.deepEqual(out.channels[0], [0, 0]);
});
