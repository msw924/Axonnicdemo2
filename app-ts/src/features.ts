/**
 * Feature extraction aligned with ml/features (Python). Runtime must match training feature_set.
 */

const LOG_EPS = 1e-12;

export type FeatureMeta = {
  feature_set?: string;
  n_features?: number;
  num_channels?: number;
};

function extractPrimary(window2d: number[][]): number[] {
  const features: number[] = [];
  for (const ch of window2d) {
    if (ch.length === 0) continue;
    const n = ch.length;
    const sum = ch.reduce((a, b) => a + b, 0);
    const mean = sum / n;
    const variance = ch.reduce((acc, x) => acc + (x - mean) ** 2, 0) / n;
    const rms = Math.sqrt(Math.max(0, variance));
    const minVal = Math.min(...ch);
    const maxVal = Math.max(...ch);
    features.push(mean, rms, minVal, maxVal);
  }
  return features;
}

function zcr(ch: number[]): number {
  const n = ch.length;
  if (n < 2) return 0;
  let count = 0;
  for (let i = 1; i < n; i++) {
    if ((ch[i] >= 0) !== (ch[i - 1] >= 0)) count++;
  }
  return count / (n - 1);
}

function wl(ch: number[]): number {
  if (ch.length < 2) return 0;
  let s = 0;
  for (let i = 1; i < ch.length; i++) s += Math.abs(ch[i] - ch[i - 1]);
  return s;
}

function ssc(ch: number[], threshold = 0): number {
  const n = ch.length;
  if (n < 3) return 0;
  let count = 0;
  for (let i = 2; i < n; i++) {
    const d1 = ch[i - 1] - ch[i - 2];
    const d2 = ch[i] - ch[i - 1];
    if ((d2 > threshold && d1 < -threshold) || (d2 < -threshold && d1 > threshold)) count++;
  }
  return count;
}

function iav(ch: number[]): number {
  if (ch.length === 0) return 0;
  return ch.reduce((a, x) => a + Math.abs(x), 0) / ch.length;
}

function wamp(ch: number[], threshold: number): number {
  if (ch.length < 2 || threshold <= 0) return 0;
  let c = 0;
  for (let i = 0; i < ch.length - 1; i++) {
    if (Math.abs(ch[i] - ch[i + 1]) > threshold) c++;
  }
  return c;
}

function dv(ch: number[]): number {
  const n = ch.length;
  if (n < 2) return 0;
  const diffs: number[] = [];
  for (let i = 1; i < n; i++) diffs.push(ch[i] - ch[i - 1]);
  const meanD = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  return diffs.reduce((acc, d) => acc + (d - meanD) ** 2, 0) / diffs.length;
}

function logDetector(ch: number[]): number {
  if (ch.length === 0) return 0;
  const s = ch.reduce((acc, x) => acc + Math.log(Math.abs(x) + LOG_EPS), 0) / ch.length;
  return Math.exp(s);
}

function extractSecondaryTime(window2d: number[][], wampThreshold: number): number[] {
  const out: number[] = [];
  for (const ch of window2d) {
    if (ch.length === 0) continue;
    out.push(zcr(ch), wl(ch), ssc(ch), iav(ch), wamp(ch, wampThreshold), dv(ch), logDetector(ch));
  }
  return out;
}

/** Real-input FFT magnitudes for bins k = 0..floor(n/2), same length as numpy.fft.rfft */
function rfftMagnitudes(ch: number[]): number[] {
  const n = ch.length;
  if (n < 2) return [];
  const out: number[] = [];
  const half = Math.floor(n / 2);
  for (let k = 0; k <= half; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const angle = (-2 * Math.PI * k * i) / n;
      re += ch[i] * Math.cos(angle);
      im += ch[i] * Math.sin(angle);
    }
    out.push(Math.sqrt(re * re + im * im));
  }
  return out;
}

function spectralCentroid(freqs: number[], mag: number[]): number {
  let totalP = 0;
  for (const p of mag) totalP += p;
  if (totalP <= 0) return 0;
  let s = 0;
  for (let i = 0; i < freqs.length && i < mag.length; i++) s += freqs[i] * mag[i];
  return s / totalP;
}

function spectralSpread(freqs: number[], mag: number[], centroid: number): number {
  let totalP = 0;
  for (const p of mag) totalP += p;
  if (totalP <= 0) return 0;
  let v = 0;
  for (let i = 0; i < freqs.length && i < mag.length; i++) {
    v += mag[i] * (freqs[i] - centroid) ** 2;
  }
  return Math.sqrt(Math.max(0, v / totalP));
}

function spectralEntropy(mag: number[]): number {
  const total = mag.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  let ent = 0;
  const eps = 1e-12;
  for (const p of mag) {
    const pk = p / total;
    if (pk > eps) ent -= pk * Math.log(pk);
  }
  return ent;
}

function bandPowers(freqs: number[], mag: number[], bandEdges: number[]): number[] {
  const nBands = Math.max(0, bandEdges.length - 1);
  const out = new Array(nBands).fill(0);
  if (!freqs.length || !mag.length) return out;
  for (let i = 0; i < freqs.length && i < mag.length; i++) {
    const f = freqs[i];
    const power = mag[i] * mag[i];
    for (let b = 0; b < nBands; b++) {
      if (bandEdges[b] <= f && f < bandEdges[b + 1]) {
        out[b] += power;
        break;
      }
    }
  }
  return out;
}

function extractSecondaryFrequency(window2d: number[][], bandEdges: number[]): number[] {
  const out: number[] = [];
  for (const ch of window2d) {
    if (ch.length === 0) continue;
    const mag = rfftMagnitudes(ch);
    if (mag.length === 0) {
      out.push(0, 0, 0, ...new Array(Math.max(0, bandEdges.length - 1)).fill(0));
      continue;
    }
    const n = ch.length;
    const freqs = mag.map((_, k) => k / n);
    const cent = spectralCentroid(freqs, mag);
    out.push(cent, spectralSpread(freqs, mag, cent), spectralEntropy(mag));
    out.push(...bandPowers(freqs, mag, bandEdges));
  }
  return out;
}

function correlationUpperTriangle(window2d: number[][]): number[] {
  const C = window2d.length;
  const n = window2d[0]?.length ?? 0;
  if (C < 2 || n < 2) return [];
  const means = window2d.map((ch) => ch.reduce((a, x) => a + x, 0) / n);
  const out: number[] = [];
  for (let i = 0; i < C; i++) {
    for (let j = i + 1; j < C; j++) {
      let cov = 0;
      for (let k = 0; k < n; k++) {
        cov += (window2d[i][k] - means[i]) * (window2d[j][k] - means[j]);
      }
      cov /= n - 1;
      let stdI = 0;
      let stdJ = 0;
      for (let k = 0; k < n; k++) {
        stdI += (window2d[i][k] - means[i]) ** 2;
        stdJ += (window2d[j][k] - means[j]) ** 2;
      }
      stdI = Math.sqrt(stdI / (n - 1));
      stdJ = Math.sqrt(stdJ / (n - 1));
      out.push(stdI > 0 && stdJ > 0 ? cov / (stdI * stdJ) : 0);
    }
  }
  return out;
}

function covarianceUpperTriangle(window2d: number[][]): number[] {
  const C = window2d.length;
  const n = window2d[0]?.length ?? 0;
  if (C < 2 || n < 2) return [];
  const means = window2d.map((ch) => ch.reduce((a, x) => a + x, 0) / n);
  const out: number[] = [];
  for (let i = 0; i < C; i++) {
    for (let j = i + 1; j < C; j++) {
      let c = 0;
      for (let k = 0; k < n; k++) {
        c += (window2d[i][k] - means[i]) * (window2d[j][k] - means[j]);
      }
      out.push(c / (n - 1));
    }
  }
  return out;
}

function extractSecondaryCross(window2d: number[][]): number[] {
  return [...correlationUpperTriangle(window2d), ...covarianceUpperTriangle(window2d)];
}

const DEFAULT_BAND_EDGES = [0, 1 / 3, 2 / 3, 1];

/**
 * Extract feature vector matching Python ml/features for the given set name.
 */
export function extractFeaturesBySet(
  window2d: number[][],
  featureSet: string,
  wampThreshold: number,
  bandEdges: number[] = DEFAULT_BAND_EDGES
): number[] {
  const fe = featureSet.trim() || "primary";
  const out: number[] = [];
  out.push(...extractPrimary(window2d));
  if (fe === "primary+time" || fe === "primary+time+freq" || fe === "full") {
    out.push(...extractSecondaryTime(window2d, wampThreshold));
  }
  if (fe === "primary+time+freq" || fe === "full") {
    out.push(...extractSecondaryFrequency(window2d, bandEdges));
  }
  if (fe === "full") {
    out.push(...extractSecondaryCross(window2d));
  }
  return out;
}

/**
 * Back-compat: primary-only (legacy callers).
 */
export function extractFeatures(window2d: number[][]): number[] {
  return extractPrimary(window2d);
}

export function extractFeaturesForInference(
  window2d: number[][],
  meta: FeatureMeta,
  opts: { wampThreshold: number; bandEdges: number[] }
): number[] {
  const setName = meta.feature_set ?? "primary";
  return extractFeaturesBySet(window2d, setName, opts.wampThreshold, opts.bandEdges);
}
