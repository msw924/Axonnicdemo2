/**
 * Central config for app-ts. Loads .env from project root and exposes typed values.
 * All AXONNIC_* env vars are read here; no raw process.env elsewhere.
 */

import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..", "..");

import dotenv from "dotenv";
import { LIVE_PREVIEW_AGGREGATIONS, type LivePreviewAggregation } from "./live-preview-aggregate.js";

dotenv.config({ path: path.join(projectRoot, ".env") });

function env(key: string, defaultVal: string): string {
  const v = process.env[key];
  if (v === undefined || (typeof v === "string" && v.trim() === "")) return defaultVal;
  return typeof v === "string" ? v.trim() : String(v);
}

function envInt(key: string, defaultVal: number): number {
  const raw = process.env[key];
  if (raw === undefined || (typeof raw === "string" && raw.trim() === "")) return defaultVal;
  const n = parseInt(String(raw).trim(), 10);
  return Number.isNaN(n) ? defaultVal : n;
}

function envFloat(key: string, defaultVal: number): number {
  const raw = process.env[key];
  if (raw === undefined || (typeof raw === "string" && raw.trim() === "")) return defaultVal;
  const n = parseFloat(String(raw).trim());
  return Number.isNaN(n) ? defaultVal : n;
}

function envBool(key: string, defaultVal: boolean): boolean {
  const raw = process.env[key];
  if (raw === undefined || (typeof raw === "string" && raw.trim() === "")) return defaultVal;
  const s = String(raw).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(s)) return true;
  if (["0", "false", "no", "off"].includes(s)) return false;
  return defaultVal;
}

function envLivePreviewAggregation(key: string, defaultVal: LivePreviewAggregation): LivePreviewAggregation {
  const raw = env(key, defaultVal);
  return (LIVE_PREVIEW_AGGREGATIONS as readonly string[]).includes(raw)
    ? (raw as LivePreviewAggregation)
    : defaultVal;
}

const modelsDirRaw = env("AXONNIC_MODELS_DIR", "models");
const modelsDirResolved = path.isAbsolute(modelsDirRaw)
  ? modelsDirRaw
  : path.join(projectRoot, modelsDirRaw);

function parseBandEdges(raw: string): number[] {
  const parts = raw.split(",").map((s) => parseFloat(s.trim()));
  if (parts.length >= 2 && parts.every((x) => !Number.isNaN(x))) return parts;
  return [0, 1 / 3, 2 / 3, 1];
}

const DEFAULT_CANONICAL_LABELS: readonly string[] = [
  "fist", "Wrist Flexion", "side",
  "3-Finger Flexion", "3-Finger Extension", "Wrist Extension",
];
function parseCanonicalLabels(raw: string): readonly string[] {
  const parts = raw.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  return parts.length > 0 ? parts : DEFAULT_CANONICAL_LABELS;
}

const dataDirRaw = env("AXONNIC_DATA_DIR", "data");
const dataDirResolved = path.isAbsolute(dataDirRaw)
  ? dataDirRaw
  : path.join(projectRoot, dataDirRaw);

const movementLabelsDirRaw = env("AXONNIC_MOVEMENT_LABELS_DIR", "");
const movementLabelsDirResolved =
  movementLabelsDirRaw !== ""
    ? path.isAbsolute(movementLabelsDirRaw)
      ? movementLabelsDirRaw
      : path.join(projectRoot, movementLabelsDirRaw)
    : path.join(dataDirResolved, "movement_labels");

const onnxModelEnv = process.env.AXONNIC_ONNX_MODEL_PATH;
const onnxMetaEnv = process.env.AXONNIC_ONNX_META_PATH;

export const config = {
  projectRoot,
  db: {
    host: env("AXONNIC_DB_HOST", "localhost"),
    port: envInt("AXONNIC_DB_PORT", 5433),
    name: env("AXONNIC_DB_NAME", "axonnic"),
    user: env("AXONNIC_DB_USER", "axonnic"),
    password: env("AXONNIC_DB_PASSWORD", "dev"),
  },
  meacsPort: envInt("AXONNIC_MEACS_PORT", 45453),
  /** Advertise `_meacs_02._tcp.local` for MEACS device discovery using macOS dns-sd. */
  meacsMdnsAdvertise: envBool("AXONNIC_MEACS_MDNS_ADVERTISE", true),
  /** Service instance announced for `_meacs_02._tcp.local` (seen as `meacs02` in captures). */
  meacsMdnsInstance: env("AXONNIC_MEACS_MDNS_INSTANCE", "meacs02"),
  /** When true, bind UDP on the same port to log subnet broadcasts and unicast datagrams (TCP unchanged). */
  meacsUdpListen: envBool("AXONNIC_MEACS_UDP_LISTEN", true),
  webPort: envInt("AXONNIC_WEB_PORT", 5000),
  handshakeTimeoutMs: envInt("AXONNIC_HANDSHAKE_TIMEOUT_SEC", 10) * 1000,
  recvSize: envInt("AXONNIC_RECV_SIZE", 8192),
  /** Data root; raw files in dataDir/raw; cropped label CSVs in movementLabelsDir */
  dataDir: dataDirResolved,
  rawDataDir: path.join(dataDirResolved, "raw"),
  /** Cropped CSVs from Label page (movement types + other + _import for non-movement API); subdirs per movement slug + other/ + _import/ */
  movementLabelsDir: movementLabelsDirResolved,
  labellingJsonPath: path.join(dataDirResolved, "labelling.json"),
  onnxModelPath:
    onnxModelEnv && onnxModelEnv.trim() !== ""
      ? (path.isAbsolute(onnxModelEnv) ? onnxModelEnv : path.join(projectRoot, onnxModelEnv))
      : path.join(modelsDirResolved, "movement_model.onnx"),
  onnxMetaPath:
    onnxMetaEnv && onnxMetaEnv.trim() !== ""
      ? (path.isAbsolute(onnxMetaEnv) ? onnxMetaEnv : path.join(projectRoot, onnxMetaEnv))
      : path.join(modelsDirResolved, "movement_model_meta.json"),
  /** Directory containing movement_model.onnx, artifacts/, active_model.json */
  modelsDir: modelsDirResolved,
  wampThreshold: envFloat("AXONNIC_WAMP_THRESHOLD", 0.01),
  /** Comma-separated band edges as fractions of Nyquist, e.g. 0,0.333333,0.666667,1 */
  featureBandEdges: parseBandEdges(env("AXONNIC_FEATURE_BAND_EDGES", "0,0.3333333333333333,0.6666666666666666,1")),
  predSmoothWindow: envInt("AXONNIC_PRED_SMOOTH_WINDOW", 3),
  /** Optional monitor-specific smoothing window. Falls back to predSmoothWindow when unset/invalid. */
  predSmoothWindowMonitor: Math.max(1, envInt("AXONNIC_PRED_SMOOTH_WINDOW_MONITOR", envInt("AXONNIC_PRED_SMOOTH_WINDOW", 3))),
  predConfidenceMin: envFloat("AXONNIC_PRED_CONFIDENCE_MIN", 0.55),
  /** Live demo `.sig` decode — matches Python defaults; override via env for tuning */
  liveDemoFs: envFloat("AXONNIC_LIVE_DEMO_FS", 2049.122),
  liveDemoMaxAuxPoints: envInt("AXONNIC_LIVE_DEMO_MAX_AUX_POINTS", 8000),
  /** Derived movement-start timing calibration (seconds) when manual windows are unavailable. */
  liveDemoPreWaitSec: envFloat("AXONNIC_LIVE_DEMO_PRE_WAIT_SEC", 5),
  liveDemoPostWaitSec: envFloat("AXONNIC_LIVE_DEMO_POST_WAIT_SEC", 5),
  /** Session-default global derived marker shift in Label UI (seconds). */
  liveDemoDerivedAnchorShiftSec: envFloat("AXONNIC_LIVE_DEMO_DERIVED_ANCHOR_SHIFT_SEC", 1),
  /**
   * Label API: max samples per channel for live_demo `*_EMG_raw.sig` preview (smaller = faster load).
   * 0 = no cap (load full recording).
   */
  labelSigPreviewMaxSamples: envInt("AXONNIC_LABEL_SIG_PREVIEW_MAX_SAMPLES", 500_000),
  /** Minimum cropped segment length (samples / CSV rows) to align with ml/train.py window size. */
  labelMinSegmentSamples: envInt("AXONNIC_LABEL_MIN_SEGMENT_SAMPLES", 256),
  /** When true, POST /api/label/segment rejects movement saves shorter than labelMinSegmentSamples. */
  labelRejectShortSegment: env("AXONNIC_LABEL_REJECT_SHORT", "").toLowerCase() === "true",
  /**
   * Live monitor ring history (seconds) retained server-side at full sample rate.
   * The browser receives aggregated bins from this ring, not full-rate samples.
   */
  livePreviewHistorySec: Math.max(1, envInt("AXONNIC_LIVE_PREVIEW_HISTORY_SEC", 120)),
  /** Default display bin width for monitor overview aggregation. */
  livePreviewBinMs: Math.max(1, envInt("AXONNIC_LIVE_PREVIEW_BIN_MS", 10)),
  /** Default display aggregation mode for monitor bins. */
  livePreviewAggregation: envLivePreviewAggregation("AXONNIC_LIVE_PREVIEW_AGGREGATION", "rms"),
  /** Optional extra moving-average smoothing over display bins (0 disables). */
  livePreviewDisplaySmoothBins: Math.max(0, envInt("AXONNIC_LIVE_PREVIEW_DISPLAY_SMOOTH_BINS", 0)),
  /** Payload budget: max display points per channel after adaptive coarsening. */
  livePreviewDisplayPoints: Math.max(200, envInt("AXONNIC_LIVE_PREVIEW_DISPLAY_POINTS", 6000)),
  /** Max samples per channel retained in the ring. Default covers ~120 seconds at 2048 Hz. */
  livePreviewMaxSamples: Math.max(1, envInt("AXONNIC_LIVE_PREVIEW_MAX_SAMPLES", 245_760)),
  /** Retained prediction history used to build optional monitor timeline overlays. */
  livePreviewPredictionHistorySec: Math.max(30, envInt("AXONNIC_LIVE_PREVIEW_PREDICTION_HISTORY_SEC", 240)),
  keyboard: {
    debounceFrames: Math.max(1, envInt("AXONNIC_KB_DEBOUNCE_FRAMES", 3)),
    tapDurationMs: Math.max(10, envInt("AXONNIC_KB_TAP_DURATION_MS", 50)),
    holdRepeatMs: Math.max(20, envInt("AXONNIC_KB_HOLD_REPEAT_MS", 60)),
  },
  movementMappingsPath: path.join(dataDirResolved, "movement_mappings.json"),
  canonicalLabels: parseCanonicalLabels(env("AXONNIC_CANONICAL_LABELS", "")),
};
