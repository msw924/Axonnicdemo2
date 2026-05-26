/**
 * Load ONNX model and run inference. No Python at runtime.
 * Model paths: AXONNIC_ONNX_* or models/active_model.json (see resolveActiveModelPaths).
 */

import * as fs from "fs";
import * as path from "path";
import { InferenceSession, Tensor } from "onnxruntime-node";
import { config } from "./config.js";
import { extractFeaturesForInference, type FeatureMeta } from "./features.js";

export interface InferenceMeta extends FeatureMeta {
  classes: string[];
  window_samples: number;
  step_samples?: number;
  feature_names?: string[];
  class_to_idx?: Record<string, number>;
}

let session: InferenceSession | null = null;
let meta: InferenceMeta = { classes: [], window_samples: 256 };

export function resolveActiveModelPaths(cfg: typeof config): { modelPath: string; metaPath: string } {
  const activePath = path.join(cfg.modelsDir, "active_model.json");
  if (fs.existsSync(activePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(activePath, "utf-8")) as {
        onnx_path?: string;
        meta_path?: string;
      };
      const om = raw.onnx_path;
      const mm = raw.meta_path;
      if (typeof om === "string" && typeof mm === "string") {
        return {
          modelPath: path.isAbsolute(om) ? om : path.join(cfg.projectRoot, om),
          metaPath: path.isAbsolute(mm) ? mm : path.join(cfg.projectRoot, mm),
        };
      }
    } catch {
      /* use defaults */
    }
  }
  return { modelPath: cfg.onnxModelPath, metaPath: cfg.onnxMetaPath };
}

export async function loadModel(
  modelPath?: string,
  metaPath?: string
): Promise<void> {
  const resolved = resolveActiveModelPaths(config);
  const mp = modelPath ?? resolved.modelPath;
  const mt = metaPath ?? resolved.metaPath;
  if (fs.existsSync(mt)) {
    const raw = fs.readFileSync(mt, "utf-8");
    meta = JSON.parse(raw) as InferenceMeta;
  }
  if (fs.existsSync(mp)) {
    session = await InferenceSession.create(mp);
  } else {
    session = null;
    console.warn(`No ONNX model at ${mp}. Run ml/train.py and ml/export_onnx.py.`);
  }
}

export async function reloadModel(modelPath: string, metaPath: string): Promise<void> {
  let newSession: InferenceSession | null = null;
  if (fs.existsSync(metaPath)) {
    const raw = fs.readFileSync(metaPath, "utf-8");
    meta = JSON.parse(raw) as InferenceMeta;
  }
  if (fs.existsSync(modelPath)) {
    newSession = await InferenceSession.create(modelPath);
  }
  session = newSession;
}

export function getMeta(): InferenceMeta {
  return meta;
}

export function getClasses(): string[] {
  return meta.classes.slice();
}

export async function predict(window2d: number[][]): Promise<{ label: string; confidence: number; probabilities: number[] }> {
  const features = extractFeaturesForInference(window2d, meta, {
    wampThreshold: config.wampThreshold,
    bandEdges: config.featureBandEdges,
  });
  const expected = meta.n_features;
  if (typeof expected === "number" && expected > 0 && features.length !== expected) {
    console.warn(
      `Feature length mismatch: got ${features.length}, meta.n_features=${expected}. Check feature_set vs training.`
    );
  }
  if (!session) {
    return {
      label: meta.classes[0] ?? "unknown",
      confidence: 0,
      probabilities: meta.classes.map(() => 0),
    };
  }
  const inputName = session.inputNames[0];
  const dims = [1, features.length];
  const tensor = new Tensor("float32", new Float32Array(features), dims);
  const results = (await session.run({ [inputName]: tensor })) as Record<string, Tensor>;
  // skl2onnx RF exports two outputs: 'label' (int64) and 'probabilities' (float32).
  // Always prefer the float32 probability tensor to avoid BigInt arithmetic errors.
  const outputName =
    session.outputNames.find((n) => results[n]?.type === "float32") ??
    session.outputNames[0];
  const output = results[outputName];
  if (!output || !("data" in output)) {
    return { label: "unknown", confidence: 0, probabilities: meta.classes.map(() => 0) };
  }
  const data = (output as Tensor).data as Float32Array;
  const size = (output as Tensor).dims?.reduce((a, b) => Number(a) * Number(b), 1) ?? data.length;
  let predIdx = 0;
  if (size === 1) {
    predIdx = Math.round(data[0]);
  } else {
    let maxVal = data[0];
    for (let i = 1; i < size; i++) {
      if (data[i] > maxVal) {
        maxVal = data[i];
        predIdx = i;
      }
    }
  }
  const label = meta.classes[predIdx] ?? "unknown";
  const confidence = size > 1 ? data[predIdx] : 1;
  const nClasses = meta.classes.length;
  const probabilities = size > 1
    ? Array.from(data.subarray(0, nClasses)).map(Number)
    : meta.classes.map((_, i) => (i === predIdx ? 1 : 0));
  return { label, confidence: Number(confidence), probabilities };
}

/** Smoke test: run predict on zeros with correct channel layout (uses active session). */
export async function smokeTestPredict(numChannels: number, windowSamples: number): Promise<boolean> {
  const w: number[][] = [];
  for (let c = 0; c < numChannels; c++) {
    w.push(new Array(windowSamples).fill(0));
  }
  try {
    await predict(w);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load a specific ONNX file and run one forward pass with zero window + meta (does not swap global session).
 */
export async function forwardSmokeOnnx(
  onnxPath: string,
  metaPartial: InferenceMeta
): Promise<{ ok: boolean; error?: string }> {
  let sess: InferenceSession | null = null;
  try {
    sess = await InferenceSession.create(onnxPath);
    const nc = Math.max(1, metaPartial.num_channels ?? 1);
    const ws = metaPartial.window_samples ?? 256;
    const window2d: number[][] = Array.from({ length: nc }, () => new Array(ws).fill(0));
    const features = extractFeaturesForInference(window2d, metaPartial, {
      wampThreshold: config.wampThreshold,
      bandEdges: config.featureBandEdges,
    });
    const expected = metaPartial.n_features;
    if (typeof expected === "number" && expected > 0 && features.length !== expected) {
      return {
        ok: false,
        error: `Feature length ${features.length} != meta.n_features ${expected}`,
      };
    }
    const inputName = sess.inputNames[0];
    const tensor = new Tensor("float32", new Float32Array(features), [1, features.length]);
    await sess.run({ [inputName]: tensor });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
