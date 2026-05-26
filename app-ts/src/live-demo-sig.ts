/**
 * Decode live_demo *.sig EMG/AUX and compute AUX-based nominal windows (Python label_windows.py parity).
 * Notch filter (scipy filtfilt) is omitted in Node; DC removal + scaling match Python.
 */

import * as fs from "fs";

/** Default recording parameters — align with data/live_demo/live_demo_project/label_windows.py */
export const LIVE_DEMO_FS = 2049.122;
export const LIVE_DEMO_NUM_CHANNELS = 32;
const ADC_RES = 16;
const DIN = 2.4;
const GAIN = 192;
const MAX_LEV = 2 ** ADC_RES - 1;

export type AuxPulseSec = { startSec: number; endSec: number };
export type MovementStartMarker = { label: string; startSec: number };

/**
 * Decode EMG `.sig`. When `maxFrames` is set, only the first N interleaved frames are read from disk
 * (faster for long recordings when the API applies a preview cap).
 */
export function decodeEmgSigFile(filePath: string, maxFrames?: number): number[][] {
  const frameBytes = LIVE_DEMO_NUM_CHANNELS * 2;
  if (maxFrames === undefined || maxFrames <= 0) {
    const buf = fs.readFileSync(filePath);
    return decodeEmgSigBuffer(buf);
  }
  const stat = fs.statSync(filePath);
  const byteLen = Math.min(stat.size, maxFrames * frameBytes);
  const buf = Buffer.allocUnsafe(byteLen);
  const fd = fs.openSync(filePath, "r");
  try {
    fs.readSync(fd, buf, 0, byteLen, 0);
  } finally {
    fs.closeSync(fd);
  }
  return decodeEmgSigBuffer(buf);
}

export function decodeEmgSigBuffer(buf: Buffer): number[][] {
  const nU16 = Math.floor(buf.length / 2);
  const nFrames = Math.floor(nU16 / LIVE_DEMO_NUM_CHANNELS);
  const used = nFrames * LIVE_DEMO_NUM_CHANNELS;
  const channels: number[][] = [];
  for (let c = 0; c < LIVE_DEMO_NUM_CHANNELS; c++) {
    channels.push(new Array(nFrames));
  }
  for (let i = 0; i < used; i++) {
    const v = buf.readUInt16LE(i * 2);
    const frame = Math.floor(i / LIVE_DEMO_NUM_CHANNELS);
    const ch = i % LIVE_DEMO_NUM_CHANNELS;
    let x = (v / MAX_LEV) * (DIN / GAIN);
    channels[ch][frame] = x;
  }
  for (let c = 0; c < LIVE_DEMO_NUM_CHANNELS; c++) {
    const col = channels[c];
    const mean = col.reduce((a, b) => a + b, 0) / (col.length || 1);
    for (let i = 0; i < col.length; i++) col[i] -= mean;
  }
  return channels;
}

export function decodeAuxSigFile(filePath: string): Float64Array {
  if (!fs.existsSync(filePath)) return new Float64Array(0);
  const buf = fs.readFileSync(filePath);
  const n = Math.floor(buf.length / 2);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = buf.readUInt16LE(i * 2) / MAX_LEV;
  }
  return out;
}

export function detectAuxPulse(aux: Float64Array, fs: number): AuxPulseSec | null {
  if (aux.length === 0) return null;
  let mx = 0;
  for (let i = 0; i < aux.length; i++) if (aux[i] > mx) mx = aux[i];
  if (mx <= 0) return null;
  const thresh = 0.5 * mx;
  let first = -1;
  let last = -1;
  for (let i = 0; i < aux.length; i++) {
    if (aux[i] > thresh) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return null;
  return { startSec: first / fs, endSec: last / fs };
}

export type NominalWindow = { label: string; startSec: number; endSec: number };

type StartMarkerOptions = {
  preWaitSec?: number;
  postWaitSec?: number;
};

/**
 * Derive one movement start marker per label from AUX pulse span.
 * Uses the known recording structure: start pulse -> wait -> prompted labels -> wait -> end pulse.
 */
export function deriveMovementStartMarkersFromAuxPulse(
  pulse: AuxPulseSec | null,
  labels: string[],
  options?: StartMarkerOptions
): MovementStartMarker[] {
  if (!pulse || labels.length === 0) return [];
  const preWaitSec = options?.preWaitSec ?? 5;
  const postWaitSec = options?.postWaitSec ?? 5;
  const activeStart = pulse.startSec + Math.max(preWaitSec, 0);
  const activeEnd = pulse.endSec - Math.max(postWaitSec, 0);
  const activeSpan = activeEnd - activeStart;
  if (!Number.isFinite(activeSpan) || activeSpan <= 0) return [];
  const stepSec = activeSpan / labels.length;
  if (!Number.isFinite(stepSec) || stepSec <= 0) return [];
  const out: MovementStartMarker[] = [];
  for (let i = 0; i < labels.length; i++) {
    out.push({
      label: labels[i] ?? "",
      startSec: activeStart + i * stepSec,
    });
  }
  return out;
}

/** Shift derived marker start times by a global offset (seconds). */
export function shiftMovementStartMarkers(
  markers: MovementStartMarker[],
  shiftSec: number
): MovementStartMarker[] {
  if (!Number.isFinite(shiftSec) || shiftSec === 0) return markers;
  return markers.map((m) => ({ ...m, startSec: m.startSec + shiftSec }));
}

/**
 * Equal split of active AUX span (unused by Label API — grey overlays use `manual_windows.csv`; see server `loadManualWindowsForEmg`).
 */
export function nominalMovementWindows(
  aux: Float64Array,
  fs: number,
  labels: string[],
  preWaitSec: number,
  postWaitSec: number,
  windowSec: number
): NominalWindow[] {
  const pulse = detectAuxPulse(aux, fs);
  if (!pulse || labels.length === 0) return [];
  const { startSec: auxStart, endSec: auxEnd } = pulse;
  const totalSpan = auxEnd - auxStart;
  const activeSpan = totalSpan - preWaitSec - postWaitSec;
  if (activeSpan <= 0) return [];
  const n = labels.length;
  const moveDuration = activeSpan / n;
  const out: NominalWindow[] = [];
  for (let i = 0; i < n; i++) {
    const tStart = auxStart + preWaitSec + i * moveDuration;
    const tEnd = tStart + windowSec;
    out.push({ label: labels[i], startSec: tStart, endSec: tEnd });
  }
  return out;
}

/** Downsample AUX for JSON payload (max points). */
export function downsampleAux(
  aux: Float64Array,
  fs: number,
  maxPoints: number
): { t: number[]; y: number[] } {
  if (aux.length === 0) return { t: [], y: [] };
  if (aux.length <= maxPoints) {
    const t: number[] = [];
    const y: number[] = [];
    for (let i = 0; i < aux.length; i++) {
      t.push(i / fs);
      y.push(aux[i]);
    }
    return { t, y };
  }
  const step = aux.length / maxPoints;
  const t: number[] = [];
  const y: number[] = [];
  for (let j = 0; j < maxPoints; j++) {
    const i = Math.min(aux.length - 1, Math.floor(j * step));
    t.push(i / fs);
    y.push(aux[i]);
  }
  return { t, y };
}
