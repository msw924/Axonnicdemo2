/**
 * MEACS TCP listener + frame parser + ONNX inference + HTTP API.
 * No Python at runtime. Open http://localhost:WEB_PORT for live movement.
 * Label API: list raw files, load CSV for preview, save segments (cropped CSVs + manifest).
 */

import * as net from "net";
import * as dgram from "dgram";
import * as http from "http";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { createHash, randomUUID } from "crypto";
import { config } from "./config.js";
import { decodeFrame } from "./meacs-decode.js";
import {
  appendLivePreviewChannels,
  clearLivePreview,
  getLivePreviewSnapshot,
  getRawSamples,
} from "./live-preview-buffer.js";
import { LIVE_PREVIEW_AGGREGATIONS } from "./live-preview-aggregate.js";
import * as inference from "./inference.js";
import { parseFrames } from "./meacs-frames.js";
import { parseNpyBuffer } from "./npy-parser.js";
import { getRecordingById, listRecordings } from "./recordings-db.js";
import { runMigrations, dbListLabelSegments, dbUpsertLabelSegment, dbDeleteLabelSegment } from "./db.js";
import {
  LIVE_DEMO_NUM_CHANNELS,
  deriveMovementStartMarkersFromAuxPulse,
  decodeAuxSigFile,
  decodeEmgSigFile,
  detectAuxPulse,
  downsampleAux,
  shiftMovementStartMarkers,
} from "./live-demo-sig.js";
import {
  initKeyboard,
  processPrediction,
  getMappings,
  setMappings,
  validateMappings,
  getKeyboardStatus,
  setKeyboardEnabled,
  releaseAllKeys,
  subscribeKeyEvents,
} from "./keyboard-output.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Six canonical movements (same strings as data/live_demo/trial_labels.json). */
export const CANONICAL_MOVEMENTS = [
  "fist",
  "Wrist Flexion",
  "side",
  "3-Finger Flexion",
  "3-Finger Extension",
  "Wrist Extension",
] as const;

export const MOVEMENT_OTHER = "other" as const;

const CANONICAL_MOVEMENT_SET = new Set<string>(config.canonicalLabels);

/** Segment entry in labelling.json */
export interface LabellingSegment {
  id: string;
  sourcePath: string;
  startSample: number;
  endSample: number;
  label: string;
  croppedPath: string;
}

interface LabellingManifest {
  segments: LabellingSegment[];
}

export interface MeacsUdpBeacon {
  from: string;
  length: number;
  previewHex: string;
  at: string;
}

export interface AppState {
  movement: string;
  confidence: number;
  status: string;
  probabilities?: number[];
  classes?: string[];
  /** Recent UDP datagrams on AXONNIC_MEACS_PORT (Wi‑Fi broadcast/unicast), newest last. */
  udpBeacons?: MeacsUdpBeacon[];
}

const state: AppState = {
  movement: "Waiting for device...",
  confidence: 0,
  status: config.meacsUdpListen
    ? `Listening on TCP+UDP ${config.meacsPort}`
    : `Listening on TCP ${config.meacsPort}`,
};

type PredictionPoint = {
  atMs: number;
  label: string;
  confidence: number;
};

type PredictionSegment = {
  label: string;
  confidence: number;
  startSec: number;
  endSec: number;
};

const predictionHistory: PredictionPoint[] = [];

function appendPredictionPoint(label: string, confidence: number): void {
  const nowMs = Date.now();
  predictionHistory.push({ atMs: nowMs, label, confidence });
  const oldestMs = nowMs - config.livePreviewPredictionHistorySec * 1000;
  while (predictionHistory.length > 0 && predictionHistory[0]!.atMs < oldestMs) {
    predictionHistory.shift();
  }
}

function buildPredictionSegments(historySec: number): PredictionSegment[] {
  const nowMs = Date.now();
  const fromMs = nowMs - Math.max(1, historySec) * 1000;
  const inWindow = predictionHistory.filter((p) => p.atMs >= fromMs);
  if (inWindow.length === 0) return [];
  const segments: PredictionSegment[] = [];
  let curLabel = inWindow[0]!.label;
  let curStart = inWindow[0]!.atMs;
  let confSum = inWindow[0]!.confidence;
  let confN = 1;
  for (let i = 1; i < inWindow.length; i++) {
    const point = inWindow[i]!;
    if (point.label === curLabel) {
      confSum += point.confidence;
      confN += 1;
      continue;
    }
    segments.push({
      label: curLabel,
      confidence: confN > 0 ? confSum / confN : 0,
      startSec: Math.max(0, (curStart - fromMs) / 1000),
      endSec: Math.max(0, (point.atMs - fromMs) / 1000),
    });
    curLabel = point.label;
    curStart = point.atMs;
    confSum = point.confidence;
    confN = 1;
  }
  segments.push({
    label: curLabel,
    confidence: confN > 0 ? confSum / confN : 0,
    startSec: Math.max(0, (curStart - fromMs) / 1000),
    endSec: Math.max(0, (nowMs - fromMs) / 1000),
  });
  return segments.filter((s) => s.endSec - s.startSec > 0);
}

function emitDebugLog(hypothesisId: string, location: string, message: string, data: Record<string, unknown>): void {
  // #region agent log
  fetch("http://127.0.0.1:7584/ingest/7a2aad34-0dca-4949-8351-7087f1c95b00", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "0d6f4b" },
    body: JSON.stringify({
      sessionId: "0d6f4b",
      runId: "repro-1",
      hypothesisId,
      location,
      message,
      data,
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
}

function recvUntilToken(socket: net.Socket, timeoutMs: number, token: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      socket.removeAllListeners("data");
      emitDebugLog("H2", "server.ts:recvUntilToken", "Handshake timeout waiting token", {
        timeoutMs,
        remoteAddress: socket.remoteAddress ?? "",
        remotePort: socket.remotePort ?? 0,
        tokenHex: token.toString("hex"),
      });
      reject(new Error("Handshake recv timeout"));
    }, timeoutMs);
    const onData = (chunk: Buffer) => {
      chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      if (buf.includes(token)) {
        clearTimeout(timer);
        socket.removeListener("data", onData);
        resolve(buf);
      }
    };
    socket.on("data", onData);
  });
}

async function handshake(socket: net.Socket): Promise<void> {
  emitDebugLog("H2", "server.ts:handshake", "Handshake start", {
    remoteAddress: socket.remoteAddress ?? "",
    remotePort: socket.remotePort ?? 0,
    localAddress: socket.localAddress ?? "",
    localPort: socket.localPort ?? 0,
  });
  socket.write(Buffer.from([0x81]));
  const step1 = await recvUntilToken(socket, config.handshakeTimeoutMs, Buffer.from("M02DA"));
  emitDebugLog("H2", "server.ts:handshake", "Handshake step1 reply", {
    text: step1.toString("utf8"),
    hex: step1.toString("hex"),
  });
  socket.write(Buffer.from([0x82]));
  const step2 = await recvUntilToken(socket, config.handshakeTimeoutMs, Buffer.from("0.5.5a"));
  emitDebugLog("H2", "server.ts:handshake", "Handshake step2 reply", {
    text: step2.toString("utf8"),
    hex: step2.toString("hex"),
  });
  socket.write(Buffer.from([0x85]));
  const step3 = await recvUntilToken(socket, config.handshakeTimeoutMs, Buffer.from([0x11]));
  emitDebugLog("H2", "server.ts:handshake", "Handshake step3 reply", {
    text: step3.toString("utf8"),
    hex: step3.toString("hex"),
  });
  socket.write(Buffer.from([0x80]));
  emitDebugLog("H2", "server.ts:handshake", "Handshake complete", {});
}

function startTcpServer(rawQueue: (Buffer | null)[]): void {
  const server = net.createServer((socket) => {
    emitDebugLog("H1", "server.ts:startTcpServer", "TCP connection accepted", {
      remoteAddress: socket.remoteAddress ?? "",
      remotePort: socket.remotePort ?? 0,
      localAddress: socket.localAddress ?? "",
      localPort: socket.localPort ?? 0,
    });
    handshake(socket).then(() => {
      state.status = `Connected (TCP ${config.meacsPort})`;
      socket.once("data", (data: Buffer) => {
        emitDebugLog("H4", "server.ts:startTcpServer", "First post-handshake payload", {
          len: data.length,
          previewHex: data.subarray(0, Math.min(24, data.length)).toString("hex"),
        });
        rawQueue.push(data);
      });
      socket.on("data", (data: Buffer) => rawQueue.push(data));
      socket.on("end", () => {
        emitDebugLog("H4", "server.ts:startTcpServer", "Socket ended", {
          remoteAddress: socket.remoteAddress ?? "",
          remotePort: socket.remotePort ?? 0,
        });
        rawQueue.push(null);
      });
      socket.on("error", (error: Error) => {
        emitDebugLog("H4", "server.ts:startTcpServer", "Socket error", {
          error: error.message,
          remoteAddress: socket.remoteAddress ?? "",
          remotePort: socket.remotePort ?? 0,
        });
        rawQueue.push(null);
      });
    }).catch((err) => {
      emitDebugLog("H2", "server.ts:startTcpServer", "Handshake failed", {
        error: err instanceof Error ? err.message : String(err),
        remoteAddress: socket.remoteAddress ?? "",
        remotePort: socket.remotePort ?? 0,
      });
      console.error("Handshake failed:", err.message);
      socket.destroy();
    });
  });
  server.listen(config.meacsPort, "0.0.0.0", () => {
    emitDebugLog("H3", "server.ts:startTcpServer", "TCP server listening", {
      bindAddress: "0.0.0.0",
      meacsPort: config.meacsPort,
    });
    console.log(`MEACS TCP listening on 0.0.0.0:${config.meacsPort}`);
  });
}

const UDP_BEACON_CAP = 15;
const UDP_PREVIEW_BYTES = 64;
const MDNS_PORT = 5353;

/** UDP on the same port number as TCP: receives broadcast/unicast to this host:port on any interface (incl. Wi‑Fi). */
function startMeacsUdpListener(): void {
  if (!config.meacsUdpListen) return;

  const sock = dgram.createSocket({ type: "udp4", reuseAddr: true });
  sock.on("message", (msg: Buffer, rinfo) => {
    const previewLen = Math.min(UDP_PREVIEW_BYTES, msg.length);
    const previewHex = msg.subarray(0, previewLen).toString("hex");
    const rec: MeacsUdpBeacon = {
      from: `${rinfo.address}:${rinfo.port}`,
      length: msg.length,
      previewHex: previewLen < msg.length ? `${previewHex}...` : previewHex,
      at: new Date().toISOString(),
    };
    if (!state.udpBeacons) state.udpBeacons = [];
    state.udpBeacons.push(rec);
    while (state.udpBeacons.length > UDP_BEACON_CAP) state.udpBeacons.shift();
    emitDebugLog("H5", "server.ts:startMeacsUdpListener", "UDP datagram received on MEACS port", {
      from: rec.from,
      length: rec.length,
      previewHex: rec.previewHex,
    });
    console.log(`[MEACS UDP] ${rec.from} len=${msg.length} hex=${rec.previewHex}`);
  });
  sock.on("error", (err: NodeJS.ErrnoException) => {
    console.error("MEACS UDP socket error:", err.message);
  });
  sock.bind(config.meacsPort, "0.0.0.0", () => {
    try {
      sock.setBroadcast(true);
    } catch {
      /* ignore */
    }
    console.log(`MEACS UDP listening on 0.0.0.0:${config.meacsPort} (broadcast + unicast)`);
  });
}

/** mDNS probe for MEACS discovery traffic (_meacs_02._tcp.local) on UDP/5353. */
function startMdnsProbe(): void {
  const sock = dgram.createSocket({ type: "udp4", reuseAddr: true });
  let mdnsSeen = 0;
  const MDNS_SAMPLE_CAP = 40;
  sock.on("message", (msg: Buffer, rinfo) => {
    mdnsSeen += 1;
    const previewLen = Math.min(96, msg.length);
    const previewHex = msg.subarray(0, previewLen).toString("hex");
    const asciiPreview = msg.subarray(0, Math.min(128, msg.length)).toString("latin1").toLowerCase();
    const meacsHint = asciiPreview.includes("meacs") || asciiPreview.includes("_meacs_02");
    if (mdnsSeen <= MDNS_SAMPLE_CAP || meacsHint) {
      emitDebugLog("H9", "server.ts:startMdnsProbe", "mDNS packet sample", {
        seq: mdnsSeen,
        meacsHint,
        from: `${rinfo.address}:${rinfo.port}`,
        len: msg.length,
        previewHex: previewLen < msg.length ? `${previewHex}...` : previewHex,
      });
    }
    if (!meacsHint) return;
    emitDebugLog("H9", "server.ts:startMdnsProbe", "mDNS MEACS packet", {
      from: `${rinfo.address}:${rinfo.port}`,
      len: msg.length,
      previewHex: previewLen < msg.length ? `${previewHex}...` : previewHex,
    });
    console.log(`[MEACS mDNS] ${rinfo.address}:${rinfo.port} len=${msg.length}`);
  });
  sock.on("error", (err: NodeJS.ErrnoException) => {
    emitDebugLog("H9", "server.ts:startMdnsProbe", "mDNS socket error", {
      error: err.message,
      code: err.code ?? "",
    });
  });
  sock.bind(MDNS_PORT, "0.0.0.0", () => {
    try {
      sock.addMembership("224.0.0.251");
    } catch {
      /* ignore */
    }
    emitDebugLog("H9", "server.ts:startMdnsProbe", "mDNS probe listening", {
      bindAddress: "0.0.0.0",
      port: MDNS_PORT,
    });
  });
}

/** Advertise `_meacs_02._tcp.local` so device discovery can find this host listener. */
function startMeacsMdnsAdvertiser(): void {
  if (!config.meacsMdnsAdvertise) return;
  const args = [
    "-R",
    config.meacsMdnsInstance,
    "_meacs_02._tcp",
    "local",
    String(config.meacsPort),
  ];
  const proc = spawn("dns-sd", args, { stdio: ["ignore", "pipe", "pipe"] });
  emitDebugLog("H10", "server.ts:startMeacsMdnsAdvertiser", "mDNS advertise start", {
    instance: config.meacsMdnsInstance,
    port: config.meacsPort,
    args,
  });
  proc.stdout.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8").trim();
    if (text.length === 0) return;
    emitDebugLog("H10", "server.ts:startMeacsMdnsAdvertiser", "dns-sd stdout", { text });
  });
  proc.stderr.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8").trim();
    if (text.length === 0) return;
    emitDebugLog("H10", "server.ts:startMeacsMdnsAdvertiser", "dns-sd stderr", { text });
  });
  proc.on("error", (error: Error) => {
    emitDebugLog("H10", "server.ts:startMeacsMdnsAdvertiser", "dns-sd spawn error", {
      error: error.message,
    });
  });
  proc.on("exit", (code: number | null, signal: NodeJS.Signals | null) => {
    emitDebugLog("H10", "server.ts:startMeacsMdnsAdvertiser", "dns-sd exited", {
      code: code ?? -1,
      signal: signal ?? "",
    });
  });
  process.on("exit", () => {
    if (!proc.killed) proc.kill("SIGTERM");
  });
}

function runInferenceLoop(rawQueue: (Buffer | null)[]): void {
  let streamBuffer = Buffer.alloc(0);
  const sampleBuffer: number[] = [];
  const maxBuffer = config.recvSize * 4;
  const recentRaw: { label: string; confidence: number }[] = [];
  let lastStable = { label: "unknown", confidence: 0 };
  let newSamplesSinceInference = 0;

  const smoothPrediction = (raw: { label: string; confidence: number }) => {
    recentRaw.push(raw);
    const win = config.predSmoothWindowMonitor;
    while (recentRaw.length > win) recentRaw.shift();
    const counts = new Map<string, { n: number; conf: number }>();
    for (const p of recentRaw) {
      const e = counts.get(p.label) ?? { n: 0, conf: 0 };
      e.n += 1;
      e.conf += p.confidence;
      counts.set(p.label, e);
    }
    let bestLabel = raw.label;
    let bestN = 0;
    for (const [lab, v] of counts) {
      if (v.n > bestN) {
        bestN = v.n;
        bestLabel = lab;
      }
    }
    const agg = counts.get(bestLabel)!;
    const avgConf = agg.conf / agg.n;
    if (avgConf < config.predConfidenceMin && lastStable.label !== "unknown") {
      return lastStable;
    }
    lastStable = { label: bestLabel, confidence: avgConf };
    return lastStable;
  };

  const poll = async () => {
    const meta = inference.getMeta();
    const windowSamples = meta.window_samples;
    const stepSamples = meta.step_samples ?? Math.round(windowSamples / 2);
    const numChannels = Math.max(1, meta.num_channels ?? 1);
    let hadData = false;
    while (rawQueue.length > 0) {
      const data = rawQueue.shift();
      if (data === undefined) break;
      if (data === null) {
        clearLivePreview();
        state.status = "Disconnected";
        streamBuffer = Buffer.alloc(0);
        sampleBuffer.length = 0;
        newSamplesSinceInference = 0;
        break;
      }
      hadData = true;
      streamBuffer = Buffer.concat([streamBuffer, data]);
      let consumedTo = 0;
      for (const frame of parseFrames(streamBuffer)) {
        const { channels, aux } = decodeFrame(frame.payload);
        const samplesPerChannel = channels[0]?.length ?? 0;
        if (samplesPerChannel <= 0) {
          break;
        }
        consumedTo = frame.offset + frame.length;
        appendLivePreviewChannels(channels, aux);
        newSamplesSinceInference += samplesPerChannel;
        for (let sampleIndex = 0; sampleIndex < samplesPerChannel; sampleIndex++) {
          for (let channelIndex = 0; channelIndex < channels.length; channelIndex++) {
            sampleBuffer.push(channels[channelIndex]?.[sampleIndex] ?? 0);
          }
        }
      }
      streamBuffer = streamBuffer.subarray(consumedTo);
      if (streamBuffer.length > maxBuffer) {
        streamBuffer = streamBuffer.subarray(streamBuffer.length - config.recvSize * 2);
      }
    }
    const needSamples = windowSamples * numChannels;
    if (sampleBuffer.length >= needSamples && newSamplesSinceInference >= stepSamples) {
      newSamplesSinceInference = 0;
      const flat = sampleBuffer.slice(-needSamples);
      let window2d: number[][];
      if (numChannels === 1) {
        window2d = [flat];
      } else {
        window2d = [];
        for (let c = 0; c < numChannels; c++) {
          const row: number[] = [];
          for (let t = 0; t < windowSamples; t++) {
            row.push(flat[t * numChannels + c]!);
          }
          window2d.push(row);
        }
      }
      try {
        const rawPred = await inference.predict(window2d);
        const out = smoothPrediction(rawPred);
        state.movement = out.label;
        state.confidence = out.confidence;
        state.probabilities = rawPred.probabilities;
        state.classes = inference.getClasses();
        appendPredictionPoint(out.label, out.confidence);
        void processPrediction(out.label, out.confidence);
      } catch (inferErr) {
        const msg = inferErr instanceof Error ? inferErr.message : String(inferErr);
        console.error(`[inference] predict failed: ${msg}`);
        state.movement = "?";
        state.confidence = 0;
      }
      sampleBuffer.splice(0, sampleBuffer.length - needSamples);
    }
    if (hadData) {
      setImmediate(poll);
    } else {
      setTimeout(poll, 4);
    }
  };
  void poll();
}

// ---------- Label API ----------

function ensureLabelDirs(): void {
  if (!fs.existsSync(config.rawDataDir)) {
    fs.mkdirSync(config.rawDataDir, { recursive: true });
  }
  if (!fs.existsSync(config.movementLabelsDir)) {
    fs.mkdirSync(config.movementLabelsDir, { recursive: true });
  }
  if (!fs.existsSync(config.labellingJsonPath)) {
    fs.writeFileSync(config.labellingJsonPath, JSON.stringify({ segments: [] }, null, 2));
  }
}

const liveDemoDir = () => path.join(config.dataDir, "live_demo");

function auxRelPathFromEmgRel(emgRel: string): string | null {
  const norm = emgRel.replace(/\\/g, "/");
  if (!/_EMG_raw\.sig$/i.test(norm)) return null;
  return norm.replace(/_EMG_raw\.sig$/i, "_AUX1_raw.sig");
}

function trialIdFromLiveDemoRel(relPath: string): string | null {
  const m = relPath.replace(/\\/g, "/").match(/PaPi\d+_\d+/);
  return m ? m[0] : null;
}

export type LiveDemoEmgCatalogEntry = {
  relPath: string;
  displayName: string;
  isDA2: boolean;
};

export type LiveDemoTrialCatalog = {
  trialId: string;
  trialDir: string;
  emgFiles: LiveDemoEmgCatalogEntry[];
  auxPath: string | null;
  preferredEmgRelPath: string | null;
  canPairDA: boolean;
};

function buildLiveDemoCatalog(): LiveDemoTrialCatalog[] {
  const root = liveDemoDir();
  if (!fs.existsSync(root)) return [];
  const out: LiveDemoTrialCatalog[] = [];
  const top = fs.readdirSync(root, { withFileTypes: true });
  for (const e of top) {
    if (!e.isDirectory() || !e.name.startsWith("PaPi")) continue;
    const trialId = e.name;
    const trialAbs = path.join(root, trialId);
    const names = fs
      .readdirSync(trialAbs, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.toLowerCase().endsWith("_emg_raw.sig"))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
    const emgFiles: LiveDemoEmgCatalogEntry[] = [];
    for (const name of names) {
      const relPath = path.join("live_demo", trialId, name).replace(/\\/g, "/");
      const isDA2 = name.includes("M02DA2");
      const daTag = name.includes("M02DA2") ? "DA2" : name.includes("M02DA1") ? "DA1" : "EMG";
      const stem = name.replace(/_EMG_raw\.sig$/i, "");
      const displayName = `${trialId} · ${daTag} · ${stem}`;
      emgFiles.push({ relPath, displayName, isDA2 });
    }
    if (emgFiles.length === 0) continue;
    const hasDA1 = emgFiles.some((f) => f.relPath.includes("M02DA1"));
    const hasDA2 = emgFiles.some((f) => f.isDA2);
    const canPairDA = hasDA1 && hasDA2;
    const preferred = emgFiles.find((f) => f.isDA2) ?? emgFiles[0] ?? null;
    const preferredEmgRelPath = preferred?.relPath ?? null;
    let auxPath: string | null = null;
    if (preferredEmgRelPath) {
      const ar = auxRelPathFromEmgRel(preferredEmgRelPath);
      if (ar) {
        const full = resolveLiveDemoPath(ar);
        if (full && fs.existsSync(full)) auxPath = ar;
      }
    }
    out.push({
      trialId,
      trialDir: path.join("live_demo", trialId).replace(/\\/g, "/"),
      emgFiles,
      auxPath,
      preferredEmgRelPath,
      canPairDA,
    });
  }
  out.sort((a, b) => a.trialId.localeCompare(b.trialId));
  return out;
}

export type LabelDataApiResponse = {
  channels: number[][];
  samplesPerChannel: number;
  labelFromFile: string | null;
  totalSamples: number;
  sampleRateHz?: number;
  timeBase?: "samples" | "seconds";
  mode?: "single" | "dual";
  dualSplitIndex?: number;
  dualGroupLabels?: string[];
  liveDemoWarning?: string;
  aux?: { t: number[]; y: number[] };
  auxPulse?: { startSec: number; endSec: number } | null;
  nominalWindows?: { label: string; startSec: number; endSec: number }[];
  movementStartMarkers?: { label: string; startSec: number; source: "manual" | "derived" }[];
};

function loadLabelChannels(
  relPath: string,
  maxSamples?: number
): {
  channels: number[][];
  samplesPerChannel: number;
  labelFromFile: string | null;
  totalSamples: number;
} {
  const full = resolveLabelSourcePath(relPath);
  if (!full || !fs.existsSync(full)) {
    throw new Error("File not found or path invalid");
  }
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".npy")) {
    const buf = fs.readFileSync(full);
    const channels = parseNpyBuffer(buf);
    const totalSamples = channels[0]?.length ?? 0;
    let useChannels = channels;
    if (typeof maxSamples === "number" && maxSamples > 0 && totalSamples > maxSamples) {
      useChannels = channels.map((ch) => ch.slice(0, maxSamples));
    }
    const samplesPerChannel = useChannels[0]?.length ?? 0;
    return {
      channels: useChannels,
      samplesPerChannel,
      labelFromFile: null,
      totalSamples,
    };
  }
  if (lower.endsWith(".sig")) {
    const stat = fs.statSync(full);
    const frameBytes = LIVE_DEMO_NUM_CHANNELS * 2;
    const fullFrames = Math.floor(stat.size / frameBytes);
    const channels = decodeEmgSigFile(
      full,
      typeof maxSamples === "number" && maxSamples > 0 ? maxSamples : undefined
    );
    const samplesPerChannel = channels[0]?.length ?? 0;
    return {
      channels,
      samplesPerChannel,
      labelFromFile: null,
      totalSamples: fullFrames,
    };
  }
  const rows = parseCsvFile(full);
  const { channels, labelFromFile, nSamples } = csvRowsToChannelsAndLabel(rows);
  let useChannels = channels;
  let totalSamples = nSamples;
  if (typeof maxSamples === "number" && maxSamples > 0 && nSamples > maxSamples) {
    useChannels = channels.map((ch) => ch.slice(0, maxSamples));
    totalSamples = nSamples;
  }
  const samplesPerChannel = useChannels[0]?.length ?? 0;
  return {
    channels: useChannels,
    samplesPerChannel,
    labelFromFile,
    totalSamples,
  };
}

/** One row from data/live_demo/manual_windows.csv (label_windows.py output). */
type ParsedManualWindowRow = {
  trialId: string;
  emgBasename: string;
  label: string;
  startSec: number;
  endSec: number;
};

let manualWindowsCsvCache: { mtimeMs: number; rows: ParsedManualWindowRow[] } | null = null;
let trialLabelsCache:
  | { mtimeMs: number; labels: Record<string, string[]> }
  | null = null;

function loadLiveDemoTrialLabels(): Record<string, string[]> {
  const primaryPath = path.join(config.dataDir, "live_demo", "trial_labels.json");
  const fallbackPath = path.join(config.dataDir, "live_demo", "trial_labels_source.json");
  const targetPath = fs.existsSync(primaryPath)
    ? primaryPath
    : fs.existsSync(fallbackPath)
      ? fallbackPath
      : null;
  if (!targetPath) {
    trialLabelsCache = null;
    return {};
  }
  let st: fs.Stats;
  try {
    st = fs.statSync(targetPath);
  } catch {
    return {};
  }
  if (trialLabelsCache && trialLabelsCache.mtimeMs === st.mtimeMs) {
    return trialLabelsCache.labels;
  }
  let rawText: string;
  try {
    rawText = fs.readFileSync(targetPath, "utf-8");
  } catch {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {};
  }
  const normalized: Record<string, string[]> = {};
  if (parsed && typeof parsed === "object") {
    for (const [trialId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(value)) {
        normalized[trialId] = value.filter((x): x is string => typeof x === "string");
        continue;
      }
      if (value && typeof value === "object") {
        const rows = (value as { labelsRecordingOrder?: unknown }).labelsRecordingOrder;
        if (Array.isArray(rows)) {
          normalized[trialId] = rows.filter((x): x is string => typeof x === "string");
        }
      }
    }
  }
  trialLabelsCache = { mtimeMs: st.mtimeMs, labels: normalized };
  return normalized;
}

function loadAllManualWindowsFromDisk(): ParsedManualWindowRow[] {
  const csvPath = path.join(liveDemoDir(), "manual_windows.csv");
  if (!fs.existsSync(csvPath)) {
    manualWindowsCsvCache = null;
    return [];
  }
  let st: fs.Stats;
  try {
    st = fs.statSync(csvPath);
  } catch {
    return [];
  }
  if (manualWindowsCsvCache && manualWindowsCsvCache.mtimeMs === st.mtimeMs) {
    return manualWindowsCsvCache.rows;
  }
  let text: string;
  try {
    text = fs.readFileSync(csvPath, "utf-8");
  } catch {
    return [];
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    manualWindowsCsvCache = { mtimeMs: st.mtimeMs, rows: [] };
    return [];
  }
  const header = lines[0].split(",").map((c) => c.trim());
  const ti = header.indexOf("trial");
  const ei = header.indexOf("emg_file");
  const li = header.indexOf("label");
  const si = header.indexOf("start_t");
  const eni = header.indexOf("end_t");
  if (ti < 0 || ei < 0 || li < 0 || si < 0 || eni < 0) {
    manualWindowsCsvCache = { mtimeMs: st.mtimeMs, rows: [] };
    return [];
  }
  const rows: ParsedManualWindowRow[] = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvLine(lines[r]);
    if (cols.length <= Math.max(ti, ei, li, si, eni)) continue;
    const startSec = parseFloat(cols[si]);
    const endSec = parseFloat(cols[eni]);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) continue;
    rows.push({
      trialId: cols[ti],
      emgBasename: cols[ei],
      label: cols[li],
      startSec,
      endSec,
    });
  }
  manualWindowsCsvCache = { mtimeMs: st.mtimeMs, rows };
  return rows;
}

/** Parity with data/live_demo/live_demo_project/label_windows.py OUT_CSV (manual_windows.csv). */
function loadManualWindowsForEmg(
  trialId: string | null,
  emgBasename: string
): { label: string; startSec: number; endSec: number }[] {
  if (!trialId) return [];
  const all = loadAllManualWindowsFromDisk();
  const out = all
    .filter((w) => w.trialId === trialId && w.emgBasename === emgBasename)
    .map((w) => ({ label: w.label, startSec: w.startSec, endSec: w.endSec }));
  out.sort((a, b) => a.startSec - b.startSec);
  return out;
}

function movementStartMarkersFromManualWindows(
  windows: { label: string; startSec: number; endSec: number }[]
): { label: string; startSec: number; source: "manual" }[] {
  return windows
    .map((w) => ({ label: w.label, startSec: w.startSec, source: "manual" as const }))
    .sort((a, b) => a.startSec - b.startSec);
}

/** Minimal CSV row split (handles quoted fields without embedded newlines). */
function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQ = true;
    } else if (c === ",") {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur.trim());
  return out;
}

function attachLiveDemoAuxOverlays(
  emgRelPath: string,
  useAux: boolean,
  derivedTimingOverrides?: {
    preWaitSec?: number;
    postWaitSec?: number;
    anchorShiftSec?: number;
  }
): Pick<
  LabelDataApiResponse,
  "aux" | "auxPulse" | "nominalWindows" | "movementStartMarkers"
> {
  const trialId = trialIdFromLiveDemoRel(emgRelPath);
  const emgBasename = path.basename(emgRelPath.replace(/\\/g, "/"));
  const nominalWindows = loadManualWindowsForEmg(trialId, emgBasename);
  const movementStartMarkersManual = movementStartMarkersFromManualWindows(nominalWindows);

  if (!useAux) {
    return movementStartMarkersManual.length > 0
      ? { nominalWindows, movementStartMarkers: movementStartMarkersManual }
      : {};
  }

  const auxRel = auxRelPathFromEmgRel(emgRelPath);
  if (!auxRel) {
    return movementStartMarkersManual.length > 0
      ? { nominalWindows, movementStartMarkers: movementStartMarkersManual }
      : {};
  }
  const fullAux = resolveLiveDemoPath(auxRel);
  if (!fullAux || !fs.existsSync(fullAux)) {
    return movementStartMarkersManual.length > 0
      ? { nominalWindows, movementStartMarkers: movementStartMarkersManual }
      : {};
  }
  const fsHz = config.liveDemoFs;
  const auxArr = decodeAuxSigFile(fullAux);
  const pulse = detectAuxPulse(auxArr, fsHz);
  let movementStartMarkers: { label: string; startSec: number; source: "manual" | "derived" }[] =
    movementStartMarkersManual;
  if (movementStartMarkers.length === 0 && pulse && trialId) {
    const trialLabels = loadLiveDemoTrialLabels()[trialId] ?? [];
    const derived = deriveMovementStartMarkersFromAuxPulse(pulse, trialLabels, {
      preWaitSec: derivedTimingOverrides?.preWaitSec ?? config.liveDemoPreWaitSec,
      postWaitSec: derivedTimingOverrides?.postWaitSec ?? config.liveDemoPostWaitSec,
    });
    if (derived.length > 0) {
      const shiftSec = derivedTimingOverrides?.anchorShiftSec ?? 0;
      const shiftedDerived = shiftMovementStartMarkers(derived, shiftSec);
      movementStartMarkers = shiftedDerived.map((m) => ({
        label: m.label,
        startSec: m.startSec,
        source: "derived" as const,
      }));
    }
  }
  return {
    aux: downsampleAux(auxArr, fsHz, config.liveDemoMaxAuxPoints),
    auxPulse: pulse,
    nominalWindows,
    movementStartMarkers,
  };
}

function getLabelDataForApi(params: {
  path: string;
  path2: string | null;
  useAux: boolean;
  maxSamples?: number;
  derivedTimingOverrides?: {
    preWaitSec?: number;
    postWaitSec?: number;
    anchorShiftSec?: number;
  };
}): LabelDataApiResponse {
  const { path: rel1, path2, useAux, maxSamples, derivedTimingOverrides } = params;
  const fsHz = config.liveDemoFs;

  if (path2 && path2.trim() !== "") {
    const p1 = rel1.replace(/\\/g, "/");
    const p2 = path2.replace(/\\/g, "/");
    if (!p1.toLowerCase().endsWith(".sig") || !p2.toLowerCase().endsWith(".sig")) {
      throw new Error("Dual mode requires two .sig EMG paths");
    }
    const dir1 = path.dirname(p1);
    const dir2 = path.dirname(p2);
    if (dir1 !== dir2) {
      throw new Error("Dual EMG paths must be in the same trial folder");
    }
    const a = loadLabelChannels(p1, maxSamples);
    const b = loadLabelChannels(p2, maxSamples);
    const nFull = Math.min(a.totalSamples, b.totalSamples);
    const previewLen = Math.min(a.samplesPerChannel, b.samplesPerChannel);
    const c1 = a.channels.map((ch) => ch.slice(0, previewLen));
    const c2 = b.channels.map((ch) => ch.slice(0, previewLen));
    if (c1.length !== LIVE_DEMO_NUM_CHANNELS || c2.length !== LIVE_DEMO_NUM_CHANNELS) {
      throw new Error("Unexpected EMG channel count");
    }
    const channels = [...c1, ...c2];
    const warnings: string[] = [];
    if (a.totalSamples !== b.totalSamples) {
      warnings.push(
        `DA1 and DA2 lengths differ (${a.totalSamples} vs ${b.totalSamples} samples); aligned to ${nFull} samples.`
      );
    }
    if (
      typeof maxSamples === "number" &&
      maxSamples > 0 &&
      nFull > maxSamples &&
      previewLen === maxSamples
    ) {
      warnings.push(`Preview capped at ${previewLen} samples (maxSamples).`);
    }
    const auxExtras = attachLiveDemoAuxOverlays(p1, useAux, derivedTimingOverrides);
    return {
      channels,
      samplesPerChannel: previewLen,
      labelFromFile: null,
      totalSamples: Math.max(a.totalSamples, b.totalSamples),
      sampleRateHz: fsHz,
      timeBase: "seconds",
      mode: "dual",
      dualSplitIndex: LIVE_DEMO_NUM_CHANNELS,
      dualGroupLabels: ["DA1", "DA2"],
      liveDemoWarning: warnings.length ? warnings.join(" ") : undefined,
      ...auxExtras,
    };
  }

  const base = loadLabelChannels(rel1, maxSamples);
  const lower = rel1.toLowerCase();
  if (!lower.endsWith(".sig")) {
    return {
      ...base,
      timeBase: "samples",
    };
  }
  const auxExtras = attachLiveDemoAuxOverlays(
    rel1.replace(/\\/g, "/"),
    useAux,
    derivedTimingOverrides
  );
  return {
    ...base,
    sampleRateHz: fsHz,
    timeBase: "seconds",
    mode: "single",
    ...auxExtras,
  };
}

function deterministicMovementSegmentId(
  sourcePath: string,
  startSample: number,
  endSample: number,
  movementType: string,
  customLabel: string | undefined
): string {
  const payload = [
    sourcePath.replace(/\\/g, "/"),
    String(startSample),
    String(endSample),
    movementType.trim(),
    (customLabel ?? "").trim(),
  ].join("|");
  return createHash("sha256").update(payload).digest("hex").slice(0, 32);
}

/** Resolve path under rawDataDir; return null if escaping or dir missing. */
function resolveRawPath(relPath: string): string | null {
  if (!fs.existsSync(config.rawDataDir)) return null;
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\))+/, "");
  if (normalized.startsWith("..")) return null;
  const full = path.join(config.rawDataDir, normalized);
  const rawDirReal = fs.realpathSync(config.rawDataDir, { encoding: "utf-8" });
  const fullReal = path.resolve(full);
  if (!fullReal.startsWith(rawDirReal)) return null;
  return full;
}

/** Resolve cropped CSV under `data/movement_labels/…` (manifest `croppedPath`). Uses `/` segments only (URLs always use `/`); avoids `path.sep` vs `/` mismatch on Windows. */
function resolveMovementLabelsDataPath(relPath: string): string | null {
  const dataRoot = config.dataDir;
  if (!fs.existsSync(dataRoot)) return null;
  const normalized = path.normalize(relPath.replace(/\\/g, "/")).replace(/^(\.\.(\/|\\))+/, "");
  if (normalized.startsWith("..")) return null;
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length < 2 || parts[0].toLowerCase() !== "movement_labels") return null;
  const rest = parts.slice(1);
  const full = path.join(dataRoot, "movement_labels", ...rest);
  let dataReal: string;
  try {
    dataReal = fs.realpathSync(dataRoot, { encoding: "utf-8" });
  } catch {
    return null;
  }
  if (!fs.existsSync(full)) return null;
  let fullReal: string;
  try {
    fullReal = fs.realpathSync(full, { encoding: "utf-8" });
  } catch {
    return null;
  }
  if (!fullReal.startsWith(dataReal)) return null;
  return full;
}

/** Resolve raw file for labelling: `data/raw/…`, `data/live_demo/…`, or `data/movement_labels/…` (cropped CSV). */
function resolveLabelSourcePath(relPath: string): string | null {
  const norm = relPath.replace(/\\/g, "/").trim();
  if (norm.toLowerCase().startsWith("live_demo/")) {
    return resolveLiveDemoPath(relPath);
  }
  if (norm.toLowerCase().startsWith("movement_labels/")) {
    return resolveMovementLabelsDataPath(relPath.trim());
  }
  return resolveRawPath(relPath);
}

/** Resolve path under data/live_demo (e.g. live_demo/_cache_emg/foo.npy); return null if escaping or dir missing. */
function resolveLiveDemoPath(relPath: string): string | null {
  const dir = liveDemoDir();
  if (!fs.existsSync(dir)) return null;
  const prefix = "live_demo" + path.sep;
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\))+/, "");
  if (!normalized.toLowerCase().startsWith(prefix.toLowerCase()) || normalized.startsWith("..")) return null;
  const suffix = normalized.slice(prefix.length);
  if (suffix.startsWith("..")) return null;
  const full = path.join(dir, suffix);
  const dirReal = fs.realpathSync(dir, { encoding: "utf-8" });
  const fullReal = path.resolve(full);
  if (!fullReal.startsWith(dirReal)) return null;
  return full;
}

/** Parse CSV file into rows (array of string[]). */
function parseCsvFile(filePath: string): string[][] {
  const text = fs.readFileSync(filePath, "utf-8");
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  return lines.map((line) => line.split(",").map((c) => c.trim()));
}

/** Build channels (numeric columns) and label from CSV rows. Last column treated as label if non-numeric. */
function csvRowsToChannelsAndLabel(rows: string[][]): {
  channels: number[][];
  labelFromFile: string | null;
  nSamples: number;
} {
  if (rows.length === 0) {
    return { channels: [], labelFromFile: null, nSamples: 0 };
  }
  const ncols = rows[0].length;
  const labelCol = ncols - 1;
  const labels = new Set<string>();
  for (const r of rows) {
    if (r[labelCol] !== undefined) labels.add(r[labelCol]);
  }
  const labelFromFile = labels.size === 1 ? [...labels][0] : null;
  const numCols = labelFromFile != null ? ncols - 1 : ncols;
  const channels: number[][] = [];
  for (let c = 0; c < numCols; c++) {
    const col: number[] = [];
    for (const r of rows) {
      const val = r[c];
      const num = val === undefined ? NaN : Number(val);
      col.push(Number.isNaN(num) ? 0 : num);
    }
    channels.push(col);
  }
  const nSamples = channels[0]?.length ?? 0;
  return { channels, labelFromFile, nSamples };
}

/** PaPi trial `*_EMG_raw.sig` files so the Label UI can load EMG+AUX without using only the catalog picker. */
function listLiveDemoEmgSigFiles(): { path: string; name: string }[] {
  const root = liveDemoDir();
  if (!fs.existsSync(root)) return [];
  const out: { path: string; name: string }[] = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory() || !e.name.startsWith("PaPi")) continue;
    const trialDir = path.join(root, e.name);
    let trialFiles: fs.Dirent[];
    try {
      trialFiles = fs.readdirSync(trialDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const f of trialFiles) {
      if (!f.isFile() || !f.name.toLowerCase().endsWith("_emg_raw.sig")) continue;
      const relPath = path.join("live_demo", e.name, f.name).replace(/\\/g, "/");
      const shortStem = f.name.replace(/_EMG_raw\.sig$/i, "");
      const daTag = f.name.includes("M02DA2") ? "DA2" : f.name.includes("M02DA1") ? "DA1" : "EMG";
      out.push({
        path: relPath,
        name: `${e.name} · ${daTag} · ${shortStem}`,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function listLabelFiles(): { path: string; name: string }[] {
  ensureLabelDirs();
  const out: { path: string; name: string }[] = [];
  if (fs.existsSync(config.rawDataDir)) {
    const entries = fs.readdirSync(config.rawDataDir, { withFileTypes: true });
    for (const e of entries) {
      const lower = e.name.toLowerCase();
      if (e.isFile() && (lower.endsWith(".csv") || lower.endsWith(".npy"))) {
        out.push({ path: e.name, name: e.name });
      }
    }
  }
  const cacheEmg = path.join(liveDemoDir(), "_cache_emg");
  if (fs.existsSync(cacheEmg)) {
    const entries = fs.readdirSync(cacheEmg, { withFileTypes: true });
    for (const e of entries) {
      if (e.isFile() && e.name.toLowerCase().endsWith(".npy")) {
        const relPath = "live_demo/_cache_emg/" + e.name;
        out.push({ path: relPath, name: e.name });
      }
    }
  }
  out.push(...listLiveDemoEmgSigFiles());
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** True if absolute path is under movement_labels (safe unlink for label cleanup). */
function isUnderMovementLabelsDir(absFilePath: string): boolean {
  let mlReal: string;
  try {
    mlReal = fs.realpathSync(config.movementLabelsDir, { encoding: "utf-8" });
  } catch {
    return false;
  }
  let fileReal: string;
  try {
    fileReal = fs.realpathSync(absFilePath, { encoding: "utf-8" });
  } catch {
    return false;
  }
  return fileReal === mlReal || fileReal.startsWith(mlReal + path.sep);
}

function slugForFilename(s: string): string {
  const t = s
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return t;
}

function buildSegmentCsv(
  full: string,
  sourcePath: string,
  startSample: number,
  endSample: number,
  labelVal: string
): { start: number; end: number; csvContent: string } {
  const label = (labelVal || "unknown").trim() || "unknown";
  if (sourcePath.toLowerCase().endsWith(".npy")) {
    const buf = fs.readFileSync(full);
    const channels = parseNpyBuffer(buf);
    const totalSamples = channels[0]?.length ?? 0;
    const start = Math.max(0, Math.floor(startSample));
    const end = Math.min(totalSamples, Math.ceil(endSample));
    if (start >= end) throw new Error("Invalid segment range");
    const rows: string[] = [];
    for (let s = start; s < end; s++) {
      rows.push(channels.map((ch) => ch[s]).join(",") + "," + label);
    }
    return { start, end, csvContent: rows.join("\n") + "\n" };
  }
  if (sourcePath.toLowerCase().endsWith(".sig")) {
    const channels = decodeEmgSigFile(full);
    const totalSamples = channels[0]?.length ?? 0;
    const start = Math.max(0, Math.floor(startSample));
    const end = Math.min(totalSamples, Math.ceil(endSample));
    if (start >= end) throw new Error("Invalid segment range");
    const rows: string[] = [];
    for (let s = start; s < end; s++) {
      rows.push(channels.map((ch) => ch[s]).join(",") + "," + label);
    }
    return { start, end, csvContent: rows.join("\n") + "\n" };
  }
  const rows = parseCsvFile(full);
  const totalRows = rows.length;
  const start = Math.max(0, Math.floor(startSample));
  const end = Math.min(totalRows, Math.ceil(endSample));
  if (start >= end) throw new Error("Invalid segment range");
  const slice = rows.slice(start, end);
  const ncols = slice[0]?.length ?? 0;
  const numericCols = ncols > 0 ? ncols - 1 : 0;
  const csvContent =
    slice
      .map((row) => {
        const numPart = numericCols > 0 ? row.slice(0, numericCols).join(",") : "";
        return numericCols > 0 ? `${numPart},${label}` : label;
      })
      .join("\n") + "\n";
  return { start, end, csvContent };
}

async function saveLabelSegment(
  sourcePath: string,
  startSample: number,
  endSample: number,
  label: string
): Promise<{ id: string; croppedPath: string }> {
  const full = resolveLabelSourcePath(sourcePath);
  if (!full || !fs.existsSync(full)) {
    throw new Error("Source file not found or path invalid");
  }
  const id = randomUUID();
  const labelVal = (label || "unknown").trim();
  const safeLabel = labelVal.replace(/[^a-zA-Z0-9_-]/g, "_") || "unknown";
  const croppedFileName = `${id}.csv`;
  const labelSubdir = path.join(config.movementLabelsDir, "_import", safeLabel);
  const croppedPath = path.join(labelSubdir, croppedFileName);
  const { start, end, csvContent } = buildSegmentCsv(
    full,
    sourcePath,
    startSample,
    endSample,
    labelVal
  );
  ensureLabelDirs();
  fs.mkdirSync(labelSubdir, { recursive: true });
  fs.writeFileSync(croppedPath, csvContent, "utf-8");
  const relCroppedPath = path.relative(config.dataDir, croppedPath).replace(/\\/g, "/");
  await dbUpsertLabelSegment({
    id,
    sourcePath,
    startSample: start,
    endSample: end,
    label: labelVal,
    croppedPath: relCroppedPath,
  });
  return { id, croppedPath: relCroppedPath };
}

async function saveMovementLabelSegment(
  sourcePath: string,
  startSample: number,
  endSample: number,
  movementType: string,
  customLabel: string | undefined,
  overwrite: boolean,
  rejectShort?: boolean
): Promise<{ id: string; croppedPath: string }> {
  const full = resolveLabelSourcePath(sourcePath);
  if (!full || !fs.existsSync(full)) {
    throw new Error("Source file not found or path invalid");
  }
  const mt = movementType.trim();
  if (mt === MOVEMENT_OTHER) {
    if (!(customLabel ?? "").trim()) {
      throw new Error("customLabel is required when movementType is other");
    }
  } else if (!CANONICAL_MOVEMENT_SET.has(mt)) {
    throw new Error("Invalid movementType");
  }

  const labelForRows = mt === MOVEMENT_OTHER ? (customLabel ?? "").trim() : mt;
  const { start, end, csvContent } = buildSegmentCsv(
    full,
    sourcePath,
    startSample,
    endSample,
    labelForRows
  );

  const spanSamples = end - start;
  if (
    spanSamples < config.labelMinSegmentSamples &&
    (config.labelRejectShortSegment || rejectShort === true)
  ) {
    const err = new Error("SEGMENT_TOO_SHORT") as Error & { minSamples?: number };
    err.minSamples = config.labelMinSegmentSamples;
    throw err;
  }

  const baseName = path.basename(sourcePath, path.extname(sourcePath));
  let subdir: string;
  let fileName: string;
  if (mt === MOVEMENT_OTHER) {
    subdir = "other";
    const rawCustom = (customLabel ?? "").trim();
    let customSlug = slugForFilename(rawCustom);
    if (!customSlug) {
      customSlug = createHash("sha256").update(rawCustom).digest("hex").slice(0, 12);
    }
    fileName = `${baseName}_other_${customSlug}.csv`;
  } else {
    subdir = slugForFilename(mt);
    fileName = `${baseName}_${slugForFilename(mt)}.csv`;
  }

  ensureLabelDirs();
  const destDir = path.join(config.movementLabelsDir, subdir);
  fs.mkdirSync(destDir, { recursive: true });
  const croppedPathAbs = path.join(destDir, fileName);
  const relCroppedPath = path.relative(config.dataDir, croppedPathAbs).replace(/\\/g, "/");

  if (fs.existsSync(croppedPathAbs) && !overwrite) {
    const err = new Error("FILE_EXISTS") as Error & { relPath: string };
    err.relPath = relCroppedPath;
    throw err;
  }

  fs.writeFileSync(croppedPathAbs, csvContent, "utf-8");
  const id = deterministicMovementSegmentId(
    sourcePath,
    start,
    end,
    mt,
    mt === MOVEMENT_OTHER ? (customLabel ?? "").trim() : undefined
  );
  await dbUpsertLabelSegment({
    id,
    sourcePath,
    startSample: start,
    endSample: end,
    label: labelForRows,
    croppedPath: relCroppedPath,
  });
  return { id, croppedPath: relCroppedPath };
}

async function deleteLabelSegment(id: string): Promise<void> {
  const croppedPaths = await dbDeleteLabelSegment(id);
  for (const rel of croppedPaths) {
    const fullCropped = path.join(config.dataDir, rel);
    if (fs.existsSync(fullCropped)) {
      try { fs.unlinkSync(fullCropped); } catch { /* ignore */ }
    }
  }
}

async function serveLabelApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL
): Promise<boolean> {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");

  if (url.pathname === "/api/label/files" && req.method === "GET") {
    try {
      const files = listLabelFiles();
      res.end(JSON.stringify(files));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return true;
  }

  if (url.pathname === "/api/label/config" && req.method === "GET") {
    res.end(
      JSON.stringify({
        minSegmentSamples: config.labelMinSegmentSamples,
        rejectShortSegment: config.labelRejectShortSegment,
        liveDemoPreWaitSec: config.liveDemoPreWaitSec,
        liveDemoPostWaitSec: config.liveDemoPostWaitSec,
        liveDemoDerivedAnchorShiftSec: config.liveDemoDerivedAnchorShiftSec,
      })
    );
    return true;
  }

  if (url.pathname === "/api/labels" && req.method === "GET") {
    res.end(JSON.stringify({ labels: config.canonicalLabels }));
    return true;
  }

  if (url.pathname === "/api/collect/capture" && req.method === "POST") {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch {
      res.writeHead(400);
      res.end(JSON.stringify({ error: "Invalid JSON body" }));
      return true;
    }
    const label = typeof body.label === "string" ? body.label.trim() : "";
    const durationMs = typeof body.durationMs === "number" ? Math.round(body.durationMs) : 3000;
    if (!config.canonicalLabels.includes(label)) {
      res.writeHead(400);
      res.end(JSON.stringify({ error: `Unknown label: "${label}"` }));
      return true;
    }
    const clampedMs = Math.max(500, Math.min(10_000, durationMs));
    const channels = getRawSamples(clampedMs);
    const nSamples = channels[0]?.length ?? 0;
    if (nSamples < config.labelMinSegmentSamples) {
      res.writeHead(422);
      res.end(JSON.stringify({ error: `Only ${nSamples} samples available — is MEACS connected and streaming?` }));
      return true;
    }
    const rows: string[] = [];
    for (let t = 0; t < nSamples; t++) {
      const vals = channels.map((ch) => ch[t] ?? 0).join(",");
      rows.push(`${vals},${label}`);
    }
    const csvContent = rows.join("\n") + "\n";
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, "_") || "unknown";
    const id = randomUUID();
    const labelSubdir = path.join(config.movementLabelsDir, safeLabel);
    const croppedPath = path.join(labelSubdir, `${id}.csv`);
    ensureLabelDirs();
    fs.mkdirSync(labelSubdir, { recursive: true });
    fs.writeFileSync(croppedPath, csvContent, "utf-8");
    const relCroppedPath = path.relative(config.dataDir, croppedPath).replace(/\\/g, "/");
    await dbUpsertLabelSegment({
      id,
      sourcePath: "collect",
      startSample: 0,
      endSample: nSamples,
      label,
      croppedPath: relCroppedPath,
    });
    res.end(JSON.stringify({ saved: true, id, path: relCroppedPath, samples: nSamples }));
    return true;
  }

  if (url.pathname === "/api/label/data" && req.method === "GET") {
    const parseOptionalFloat = (raw: string | null): number | undefined => {
      if (raw == null || raw.trim() === "") return undefined;
      const parsed = parseFloat(raw);
      return Number.isFinite(parsed) ? parsed : undefined;
    };
    const pathParam = url.searchParams.get("path")?.trim() ?? "";
    const path2Param = url.searchParams.get("path2");
    const useAux = url.searchParams.get("useAux") !== "false";
    const derivedPreWaitSec = parseOptionalFloat(url.searchParams.get("derivedPreWaitSec"));
    const derivedPostWaitSec = parseOptionalFloat(url.searchParams.get("derivedPostWaitSec"));
    const derivedAnchorShiftSec = parseOptionalFloat(
      url.searchParams.get("derivedAnchorShiftSec")
    );
    const maxParam = url.searchParams.get("maxSamples");
    const maxFromQuery = maxParam ? parseInt(maxParam, 10) : NaN;
    const explicitMax =
      Number.isFinite(maxFromQuery) && maxFromQuery > 0 ? maxFromQuery : undefined;
    const lower1 = pathParam.toLowerCase();
    const lower2 = (path2Param ?? "").trim().toLowerCase();
    const isSigLabelLoad =
      lower1.endsWith(".sig") && (lower2 === "" || lower2.endsWith(".sig"));
    const defaultSigCap =
      isSigLabelLoad && config.labelSigPreviewMaxSamples > 0
        ? config.labelSigPreviewMaxSamples
        : undefined;
    const maxSamples = explicitMax ?? defaultSigCap;
    if (!pathParam) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: "Missing path" }));
      return true;
    }
    try {
      const data = getLabelDataForApi({
        path: pathParam,
        path2: path2Param,
        useAux,
        maxSamples,
        derivedTimingOverrides: {
          preWaitSec: derivedPreWaitSec,
          postWaitSec: derivedPostWaitSec,
          anchorShiftSec: derivedAnchorShiftSec,
        },
      });
      res.end(JSON.stringify(data));
    } catch (err) {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return true;
  }

  if (url.pathname === "/api/label/live-demo-catalog" && req.method === "GET") {
    try {
      const catalog = buildLiveDemoCatalog();
      res.end(JSON.stringify(catalog));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return true;
  }

  if (url.pathname === "/api/label/trial-labels" && req.method === "GET") {
    try {
      res.end(JSON.stringify(loadLiveDemoTrialLabels()));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return true;
  }

  if (url.pathname === "/api/label/timestamps-pdf" && req.method === "GET") {
    const pdfPath = path.join(config.dataDir, "live_demo", "Live_demo_time_stamps.pdf");
    if (!fs.existsSync(pdfPath)) {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "PDF not found" }));
      return true;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'inline; filename="Live_demo_time_stamps.pdf"');
    res.end(fs.readFileSync(pdfPath));
    return true;
  }

  if (url.pathname === "/api/label/segments" && req.method === "GET") {
    try {
      const rows = await dbListLabelSegments();
      const segments: LabellingSegment[] = rows.map((r) => ({
        id: r.id,
        sourcePath: r.source_path,
        startSample: r.start_sample,
        endSample: r.end_sample,
        label: r.label,
        croppedPath: r.cropped_path ?? "",
      }));
      res.end(JSON.stringify({ segments }));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return true;
  }

  if (url.pathname === "/api/label/segment" && req.method === "POST") {
    try {
      const parsed = await readJsonBody(req) as {
        sourcePath?: string;
        startSample?: number;
        endSample?: number;
        label?: string;
        movementType?: string;
        customLabel?: string;
        overwrite?: boolean;
        strict?: boolean;
      };
      const { sourcePath, startSample, endSample, label, movementType, customLabel, overwrite, strict } = parsed;
      if (
        typeof sourcePath !== "string" ||
        typeof startSample !== "number" ||
        typeof endSample !== "number"
      ) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing sourcePath, startSample, or endSample" }));
        return true;
      }
      let result: { id: string; croppedPath: string };
      if (typeof movementType === "string" && movementType.trim() !== "") {
        result = await saveMovementLabelSegment(
          sourcePath, startSample, endSample, movementType,
          typeof customLabel === "string" ? customLabel : undefined,
          overwrite === true, strict === true
        );
      } else {
        result = await saveLabelSegment(sourcePath, startSample, endSample, label ?? "unknown");
      }
      res.end(JSON.stringify(result));
    } catch (err) {
      const e = err as Error & { relPath?: string; minSamples?: number };
      if (e.message === "SEGMENT_TOO_SHORT") {
        res.statusCode = 400;
        res.end(JSON.stringify({
          error: "Segment shorter than minimum for training",
          code: "SEGMENT_TOO_SHORT",
          minSamples: e.minSamples ?? config.labelMinSegmentSamples,
        }));
        return true;
      }
      if (e.message === "FILE_EXISTS" && e.relPath) {
        res.statusCode = 409;
        res.end(JSON.stringify({ error: "File exists", exists: true, path: e.relPath }));
        return true;
      }
      res.statusCode = 400;
      res.end(JSON.stringify({ error: e.message }));
    }
    return true;
  }

  const segmentIdMatch = url.pathname.match(/^\/api\/label\/segment\/([^/]+)$/);
  if (segmentIdMatch && req.method === "DELETE") {
    const id = segmentIdMatch[1]!;
    try {
      await deleteLabelSegment(id);
      res.end(JSON.stringify({ deleted: id }));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return true;
  }

  return false;
}

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf-8");
        if (!text.trim()) {
          resolve({});
          return;
        }
        const j = JSON.parse(text) as Record<string, unknown>;
        resolve(typeof j === "object" && j !== null ? j : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function safeResolveUnderModels(relOrAbs: string): { full: string; relFromRoot: string } | null {
  const trimmed = relOrAbs.replace(/\\/g, "/").trim();
  if (!trimmed) return null;
  const abs = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(config.projectRoot, trimmed);
  const modelsReal = path.resolve(config.modelsDir);
  if (!abs.startsWith(modelsReal)) return null;
  return { full: abs, relFromRoot: path.relative(config.projectRoot, abs).replace(/\\/g, "/") };
}

function listModelArtifacts(): unknown[] {
  const base = path.join(config.modelsDir, "artifacts");
  if (!fs.existsSync(base)) return [];
  const names = fs.readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  return names.map((name) => {
    const dir = path.join(base, name);
    const onnx = path.join(dir, "movement_model.onnx");
    const metaf = path.join(dir, "movement_model_meta.json");
    let metaJson: unknown = null;
    if (fs.existsSync(metaf)) {
      try {
        metaJson = JSON.parse(fs.readFileSync(metaf, "utf-8"));
      } catch {
        metaJson = null;
      }
    }
    return {
      id: name,
      dir: path.relative(config.projectRoot, dir).replace(/\\/g, "/"),
      hasOnnx: fs.existsSync(onnx),
      hasMeta: fs.existsSync(metaf),
      meta: metaJson,
    };
  });
}

function readActiveModelPayload(): unknown {
  const p = path.join(config.modelsDir, "active_model.json");
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf-8"));
  } catch {
    return null;
  }
}

async function validateArtifactDir(artifactDirRel: string): Promise<{ ok: boolean; error?: string }> {
  const resolved = safeResolveUnderModels(artifactDirRel);
  if (!resolved) return { ok: false, error: "Invalid artifact path" };
  const onnx = path.join(resolved.full, "movement_model.onnx");
  const metaf = path.join(resolved.full, "movement_model_meta.json");
  if (!fs.existsSync(onnx)) return { ok: false, error: "movement_model.onnx missing" };
  if (!fs.existsSync(metaf)) return { ok: false, error: "movement_model_meta.json missing" };
  let metaParsed: inference.InferenceMeta;
  try {
    metaParsed = JSON.parse(fs.readFileSync(metaf, "utf-8")) as inference.InferenceMeta;
  } catch {
    return { ok: false, error: "Invalid meta JSON" };
  }
  if (!Array.isArray(metaParsed.classes) || metaParsed.classes.length === 0) {
    return { ok: false, error: "meta.classes missing" };
  }
  const fw = await inference.forwardSmokeOnnx(onnx, metaParsed);
  if (!fw.ok) return fw;
  return { ok: true };
}

function writeActiveModelFromArtifact(artifactDirRel: string): { ok: boolean; error?: string } {
  const resolved = safeResolveUnderModels(artifactDirRel);
  if (!resolved) return { ok: false, error: "Invalid artifact path" };
  const onnx = path.join(resolved.full, "movement_model.onnx");
  const metaf = path.join(resolved.full, "movement_model_meta.json");
  if (!fs.existsSync(onnx) || !fs.existsSync(metaf)) {
    return { ok: false, error: "onnx or meta missing" };
  }
  const payload = {
    artifact_dir: resolved.relFromRoot,
    onnx_path: path.relative(config.projectRoot, onnx).replace(/\\/g, "/"),
    meta_path: path.relative(config.projectRoot, metaf).replace(/\\/g, "/"),
    activated_at: new Date().toISOString(),
  };
  const activePath = path.join(config.modelsDir, "active_model.json");
  fs.writeFileSync(activePath, JSON.stringify(payload, null, 2));
  fs.copyFileSync(onnx, path.join(config.modelsDir, "movement_model.onnx"));
  fs.copyFileSync(metaf, path.join(config.modelsDir, "movement_model_meta.json"));
  return { ok: true };
}

async function serveModelsApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL
): Promise<boolean> {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");

  if (url.pathname === "/api/models" && req.method === "GET") {
    res.end(
      JSON.stringify({
        artifacts: listModelArtifacts(),
        active: readActiveModelPayload(),
      })
    );
    return true;
  }

  if (url.pathname === "/api/models/active" && req.method === "GET") {
    const active = readActiveModelPayload();
    const paths = inference.resolveActiveModelPaths(config);
    res.end(
      JSON.stringify({
        active,
        resolved: { onnxPath: paths.modelPath, metaPath: paths.metaPath },
      })
    );
    return true;
  }

  if (url.pathname === "/api/models/validate" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const dir = typeof body.artifactDir === "string" ? body.artifactDir : "";
      const v = await validateArtifactDir(dir);
      res.end(JSON.stringify(v));
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: "Bad JSON" }));
    }
    return true;
  }

  if (url.pathname === "/api/models/activate" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const dir = typeof body.artifactDir === "string" ? body.artifactDir : "";
      const v = await validateArtifactDir(dir);
      if (!v.ok) {
        res.statusCode = 400;
        res.end(JSON.stringify(v));
        return true;
      }
      const w = writeActiveModelFromArtifact(dir);
      if (!w.ok) {
        res.statusCode = 400;
        res.end(JSON.stringify(w));
        return true;
      }
      const paths = inference.resolveActiveModelPaths(config);
      await inference.reloadModel(paths.modelPath, paths.metaPath);
      res.end(JSON.stringify({ ok: true, active: readActiveModelPayload() }));
    } catch (e) {
      res.statusCode = 500;
      res.end(JSON.stringify({ ok: false, error: String(e) }));
    }
    return true;
  }

  return false;
}

async function serveRecordingsApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL
): Promise<boolean> {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");

  if (url.pathname === "/api/recordings" && req.method === "GET") {
    try {
      const items = (await listRecordings()).map((row) => ({
        id: row.id,
        filename: row.filename,
        fileFormat: row.fileFormat,
        sampleRateHz: row.sampleRateHz,
        channelCount: row.channelCount,
        totalSamples: row.totalSamples,
        trialId: row.trialId,
        uploadedAt: row.uploadedAt,
      }));
      res.end(JSON.stringify(items));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return true;
  }

  const recordingByIdMatch = url.pathname.match(/^\/api\/recordings\/([^/]+)$/);
  if (recordingByIdMatch && req.method === "GET") {
    try {
      const row = await getRecordingById(recordingByIdMatch[1]!);
      if (!row) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Recording not found" }));
        return true;
      }
      res.end(
        JSON.stringify({
          id: row.id,
          filename: row.filename,
          fileFormat: row.fileFormat,
          sampleRateHz: row.sampleRateHz,
          channelCount: row.channelCount,
          totalSamples: row.totalSamples,
          trialId: row.trialId,
          uploadedAt: row.uploadedAt,
        })
      );
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
    return true;
  }

  return false;
}

function serveConfigApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL
): boolean {
  if (url.pathname !== "/api/config" || req.method !== "GET") return false;
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      minSegmentSamples: config.labelMinSegmentSamples,
      rejectShortSegment: config.labelRejectShortSegment,
      meacsPort: config.meacsPort,
      webPort: config.webPort,
    })
  );
  return true;
}

function serveSpaAndAssets(req: http.IncomingMessage, res: http.ServerResponse, url: URL): boolean {
  if (req.method !== "GET") return false;
  const distUi = path.resolve(path.join(__dirname, "..", "dist-ui"));
  const indexPath = path.join(distUi, "index.html");
  if (!fs.existsSync(indexPath)) return false;

  const rel = url.pathname.replace(/^\/+/, "");
  const candidate = rel ? path.join(distUi, rel) : path.join(distUi, "index.html");
  const resolved = path.resolve(candidate);
  if (!resolved.startsWith(distUi)) return false;

  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    const ext = path.extname(resolved).toLowerCase();
    res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
    res.end(fs.readFileSync(resolved));
    return true;
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(fs.readFileSync(indexPath));
  return true;
}

async function serveKeyboardApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL
): Promise<boolean> {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");

  if (url.pathname === "/api/movement-mappings" && req.method === "GET") {
    res.end(JSON.stringify({ mappings: getMappings() }));
    return true;
  }

  if (url.pathname === "/api/movement-mappings" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const mappings = validateMappings(Array.isArray(body["mappings"]) ? body["mappings"] : body);
      setMappings(mappings);
      res.end(JSON.stringify({ ok: true, mappings: getMappings() }));
    } catch (err) {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Bad request" }));
    }
    return true;
  }

  if (url.pathname === "/api/keyboard/status" && req.method === "GET") {
    res.end(JSON.stringify(getKeyboardStatus()));
    return true;
  }

  if (url.pathname === "/api/keyboard/stream" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });
    res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);
    const heartbeat = setInterval(() => {
      res.write(`data: ${JSON.stringify({ type: "ping" })}\n\n`);
    }, 15000);
    const unsub = subscribeKeyEvents((event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    req.on("close", () => {
      clearInterval(heartbeat);
      unsub();
    });
    return true;
  }

  if (url.pathname === "/api/keyboard/toggle" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      if (typeof body["enabled"] !== "boolean") {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: "enabled must be boolean" }));
        return true;
      }
      setKeyboardEnabled(body["enabled"] as boolean);
      res.end(JSON.stringify(getKeyboardStatus()));
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: "Bad request" }));
    }
    return true;
  }

  if (url.pathname === "/api/keyboard/simulate" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const durationMs = typeof body["durationMs"] === "number" ? Math.min(body["durationMs"], 5000) : 800;
      let label: string;
      let confidence: number;

      if (body["random"] === true) {
        const enabled = getMappings().filter((m) => m.enabled);
        if (enabled.length === 0) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: "No enabled mappings to simulate" }));
          return true;
        }
        const picked = enabled[Math.floor(Math.random() * enabled.length)];
        label = picked.movement;
        confidence = Math.max(picked.confidenceMin + 0.05, 0.9);
      } else if (typeof body["movement"] === "string") {
        label = body["movement"];
        confidence = typeof body["confidence"] === "number" ? body["confidence"] : 0.9;
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: 'Provide "movement" or "random":true' }));
        return true;
      }

      // Feed debounceFrames worth of frames to pass the debounce gate
      for (let i = 0; i < config.keyboard.debounceFrames; i++) {
        await processPrediction(label, confidence);
      }

      res.end(JSON.stringify({ ok: true, movement: label, confidence }));

      // Release after durationMs by switching to a no-op label
      setTimeout(() => { void processPrediction("__sim_release__", 0); }, durationMs);
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Unknown" }));
    }
    return true;
  }

  return false;
}

function serveHttp(): void {
  const server = http.createServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    const url = req.url ? new URL(req.url, `http://127.0.0.1`) : null;

    void (async () => {
      if (url && (await serveLabelApi(req, res, url))) return;
      if (url && (await serveModelsApi(req, res, url))) return;
      if (url && (await serveRecordingsApi(req, res, url))) return;
      if (url && (await serveKeyboardApi(req, res, url))) return;
      if (url && serveConfigApi(req, res, url)) return;
      if (url?.pathname === "/api/live/preview" && req.method === "GET") {
        const readIntParam = (name: string): number | undefined => {
          const raw = url.searchParams.get(name);
          if (!raw) return undefined;
          const n = parseInt(raw, 10);
          return Number.isFinite(n) ? n : undefined;
        };
        const readFloatParam = (name: string): number | undefined => {
          const raw = url.searchParams.get(name);
          if (!raw) return undefined;
          const n = parseFloat(raw);
          return Number.isFinite(n) ? n : undefined;
        };
        const aggregationRaw = url.searchParams.get("aggregation") ?? undefined;
        const aggregation =
          aggregationRaw && (LIVE_PREVIEW_AGGREGATIONS as readonly string[]).includes(aggregationRaw)
            ? aggregationRaw
            : undefined;
        const snapshot = getLivePreviewSnapshot({
          maxSamplesPerChannel: readIntParam("maxSamples"),
          historySec: readFloatParam("historySec"),
          binMs: readFloatParam("binMs"),
          aggregation,
          displaySmoothBins: readIntParam("displaySmoothBins"),
          maxPointsPerChannel: readIntParam("maxPoints"),
        });
        const predictionSegments = buildPredictionSegments(snapshot.historySec);
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(
          JSON.stringify({
            ...snapshot,
            predictionSegments,
          })
        );
        return;
      }
      if (req.url === "/api/status" || req.url === "/api/prediction") {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(JSON.stringify(state));
        return;
      }
      if (url && !url.pathname.startsWith("/api") && serveSpaAndAssets(req, res, url)) return;
      res.statusCode = 404;
      res.end("Not found");
    })();
  });
  server.once("error", (err: NodeJS.ErrnoException) => {
    emitDebugLog("H7", "server.ts:serveHttp", "Web server listen error", {
      port: config.webPort,
      error: err.message,
      code: err.code ?? "",
    });
    throw err;
  });
  server.listen(config.webPort, "0.0.0.0", () => {
    emitDebugLog("H7", "server.ts:serveHttp", "Web server listening", { port: config.webPort });
    console.log(`Web UI: http://localhost:${config.webPort}`);
    const distUiIndex = path.join(__dirname, "..", "dist-ui", "index.html");
    if (!fs.existsSync(distUiIndex)) {
      console.warn(
        "SPA not found: run `npm run build` in app-ts (builds frontend to dist-ui/) before opening the browser."
      );
    }
  });
}

async function main(): Promise<void> {
  const networkInterfaces = os.networkInterfaces();
  const wifiIpv4 = (networkInterfaces.en0 ?? [])
    .find((entry) => entry?.family === "IPv4")?.address ?? "";
  emitDebugLog("H3", "server.ts:main", "Startup network snapshot", {
    meacsPort: config.meacsPort,
    webPort: config.webPort,
    wifiEn0Ipv4: wifiIpv4,
    interfaces: Object.keys(networkInterfaces),
  });
  await runMigrations();
  const paths = inference.resolveActiveModelPaths(config);
  await inference.loadModel(paths.modelPath, paths.metaPath);
  state.classes = inference.getClasses();
  const rawQueue: (Buffer | null)[] = [];
  startTcpServer(rawQueue);
  startMeacsUdpListener();
  startMdnsProbe();
  startMeacsMdnsAdvertiser();
  await initKeyboard();
  process.on("SIGINT", () => { void releaseAllKeys().then(() => process.exit(0)); });
  process.on("SIGTERM", () => { void releaseAllKeys().then(() => process.exit(0)); });
  runInferenceLoop(rawQueue);
  serveHttp();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
