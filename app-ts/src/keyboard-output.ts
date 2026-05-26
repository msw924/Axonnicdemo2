import * as fs from "fs";
import * as path from "path";
import { execFile as execFileCb } from "child_process";
import { promisify } from "util";
import { config } from "./config.js";

const execFile = promisify(execFileCb);

export type KeyMode = "hold" | "tap";

export type MovementMapping = {
  movement: string;
  keys: string[];
  mode: KeyMode;
  confidenceMin: number;
  enabled: boolean;
};

export type KeyboardStatus = {
  enabled: boolean;
  activeMovement: string | null;
  heldKeys: string[];
};

export type KeyEvent = { type: "keydown" | "keyup"; keys: string[] };
type KeyEventListener = (event: KeyEvent) => void;

const keyEventListeners = new Set<KeyEventListener>();

export function subscribeKeyEvents(fn: KeyEventListener): () => void {
  keyEventListeners.add(fn);
  return () => keyEventListeners.delete(fn);
}

function emitKeyEvent(event: KeyEvent): void {
  for (const fn of keyEventListeners) fn(event);
}

const DEFAULT_MAPPINGS: MovementMapping[] = [
  { movement: "fist",               keys: ["w"],     mode: "hold", confidenceMin: 0.65, enabled: true  },
  { movement: "Wrist Flexion",      keys: ["s"],     mode: "hold", confidenceMin: 0.65, enabled: false },
  { movement: "side",               keys: ["a"],     mode: "hold", confidenceMin: 0.65, enabled: false },
  { movement: "3-Finger Flexion",   keys: ["d"],     mode: "hold", confidenceMin: 0.65, enabled: false },
  { movement: "3-Finger Extension", keys: ["space"], mode: "tap",  confidenceMin: 0.70, enabled: false },
  { movement: "Wrist Extension",    keys: ["e"],     mode: "hold", confidenceMin: 0.65, enabled: false },
];

// macOS virtual key codes (US keyboard layout)
const KEYCODE_MAP: Record<string, number> = {
  a: 0, b: 11, c: 8, d: 2, e: 14, f: 3, g: 5, h: 4, i: 34, j: 38, k: 40,
  l: 37, m: 46, n: 45, o: 31, p: 35, q: 12, r: 15, s: 1, t: 17, u: 32,
  v: 9, w: 13, x: 7, y: 16, z: 6,
  "0": 29, "1": 18, "2": 19, "3": 20, "4": 21, "5": 23, "6": 22, "7": 26, "8": 28, "9": 25,
  space: 49, return: 36, enter: 36, tab: 48, escape: 53, esc: 53, backspace: 51, delete: 51,
  up: 126, down: 125, left: 123, right: 124,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100,
  f9: 101, f10: 109, f11: 103, f12: 111,
};

const MODIFIER_MAP: Record<string, string> = {
  shift: "shift down", ctrl: "control down", control: "control down",
  alt: "option down", option: "option down", cmd: "command down", command: "command down",
};

// macOS keycodes for modifier keys used as standalone keys (left-hand variants)
const MODIFIER_KEYCODE_MAP: Record<string, number> = {
  ctrl: 59, control: 59,
  shift: 56,
  alt: 58, option: 58,
  cmd: 55, command: 55,
};

function buildScript(keys: string[], action: "down" | "up" | "tap"): string | null {
  const modifiers: string[] = [];
  const keyCodes: number[] = [];
  for (const k of keys) {
    const lower = k.toLowerCase().trim();
    if (MODIFIER_MAP[lower]) {
      modifiers.push(MODIFIER_MAP[lower]);
    } else {
      const code = KEYCODE_MAP[lower];
      if (code !== undefined) keyCodes.push(code);
    }
  }
  // When only modifiers are specified (no regular key), fire them as standalone keys
  if (keyCodes.length === 0) {
    const standaloneKeys = keys
      .map((k) => MODIFIER_KEYCODE_MAP[k.toLowerCase().trim()])
      .filter((c): c is number => c !== undefined);
    if (standaloneKeys.length === 0) return null;
    const verb = action === "tap" ? "key code" : `key ${action} key code`;
    const lines = standaloneKeys.map((code) => `${verb} ${code}`);
    return `tell application "System Events"\n${lines.join("\n")}\nend tell`;
  }
  const modStr = modifiers.length > 0 ? ` using {${modifiers.join(", ")}}` : "";
  const verb = action === "tap" ? "key code" : `key ${action} key code`;
  const lines = keyCodes.map((code) => `${verb} ${code}${modStr}`);
  return `tell application "System Events"\n${lines.join("\n")}\nend tell`;
}

async function runOsascript(script: string): Promise<void> {
  try {
    await execFile("osascript", ["-e", script]);
  } catch (err) {
    console.warn("keyboard: osascript error:", err instanceof Error ? err.message : "Unknown");
  }
}

let keyboardEnabled = false;
let keyboardAvailable = false;
let mappingsCache: MovementMapping[] = [];
let holdState: { movement: string; keys: string[] } | null = null;
let holdRepeatTimer: ReturnType<typeof setTimeout> | null = null;
let holdRepeatActive = false;
let consecutiveFrames = 0;
let lastSeenLabel = "";

async function releaseHeld(): Promise<void> {
  if (!holdState) return;
  const { keys } = holdState;
  holdState = null;
  holdRepeatActive = false;
  if (holdRepeatTimer !== null) { clearTimeout(holdRepeatTimer); holdRepeatTimer = null; }
  emitKeyEvent({ type: "keyup", keys });
  if (keyboardAvailable) {
    const script = buildScript(keys, "up");
    if (script) await runOsascript(script);
  }
}

async function pressHold(keys: string[], movement: string): Promise<void> {
  holdState = { movement, keys };
  holdRepeatActive = true;
  const downScript = buildScript(keys, "down");
  // Repeat loop runs regardless of keyboardAvailable so SSE keydown events fire
  // continuously (browser games need repeated keydowns to sustain movement).
  // Native mode also fires osascript on each iteration to re-assert the held key
  // before macOS auto-releases the synthetic CGEvent.
  const scheduleRepeat = async (): Promise<void> => {
    if (!holdRepeatActive) return;
    emitKeyEvent({ type: "keydown", keys });
    if (keyboardAvailable && downScript) await runOsascript(downScript);
    if (holdRepeatActive) {
      holdRepeatTimer = setTimeout(() => { void scheduleRepeat(); }, config.keyboard.holdRepeatMs);
    }
  };
  void scheduleRepeat();
}

async function fireTap(keys: string[]): Promise<void> {
  emitKeyEvent({ type: "keydown", keys });
  if (keyboardAvailable) {
    const script = buildScript(keys, "tap");
    if (script) await runOsascript(script);
  }
  await new Promise<void>((r) => setTimeout(r, config.keyboard.tapDurationMs));
  emitKeyEvent({ type: "keyup", keys });
}

function saveMappingsToDisk(mappings: MovementMapping[]): void {
  const filePath = config.movementMappingsPath;
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = filePath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(mappings, null, 2));
  fs.renameSync(tmp, filePath);
}

function loadMappingsFromDisk(): void {
  const filePath = config.movementMappingsPath;
  if (!fs.existsSync(filePath)) {
    saveMappingsToDisk(DEFAULT_MAPPINGS);
    mappingsCache = DEFAULT_MAPPINGS.map((m) => ({ ...m }));
    return;
  }
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    mappingsCache = Array.isArray(parsed) ? (parsed as MovementMapping[]) : DEFAULT_MAPPINGS.map((m) => ({ ...m }));
  } catch {
    mappingsCache = DEFAULT_MAPPINGS.map((m) => ({ ...m }));
  }
}

export async function initKeyboard(): Promise<void> {
  try {
    await execFile("osascript", ["-e", "return"]);
    keyboardAvailable = true;
    console.log("keyboard: osascript ready (grant Accessibility in System Settings if keystrokes don't fire)");
  } catch {
    console.warn("keyboard: osascript unavailable — in-process keyboard output disabled (use host bridge for Docker)");
  }
  loadMappingsFromDisk();
}

export function getMappings(): MovementMapping[] {
  return mappingsCache.map((m) => ({ ...m }));
}

export function validateMappings(raw: unknown): MovementMapping[] {
  if (!Array.isArray(raw)) throw new Error("mappings must be an array");
  return (raw as unknown[]).map((item, i) => {
    if (typeof item !== "object" || item === null) throw new Error(`mapping[${i}] must be an object`);
    const m = item as Record<string, unknown>;
    if (typeof m["movement"] !== "string") throw new Error(`mapping[${i}].movement must be a string`);
    if (!Array.isArray(m["keys"]) || !(m["keys"] as unknown[]).every((k) => typeof k === "string"))
      throw new Error(`mapping[${i}].keys must be string[]`);
    if (m["mode"] !== "hold" && m["mode"] !== "tap") throw new Error(`mapping[${i}].mode must be "hold"|"tap"`);
    if (typeof m["confidenceMin"] !== "number") throw new Error(`mapping[${i}].confidenceMin must be a number`);
    if (typeof m["enabled"] !== "boolean") throw new Error(`mapping[${i}].enabled must be a boolean`);
    return {
      movement: m["movement"] as string,
      keys: m["keys"] as string[],
      mode: m["mode"] as KeyMode,
      confidenceMin: Math.min(1, Math.max(0, m["confidenceMin"] as number)),
      enabled: m["enabled"] as boolean,
    };
  });
}

export function setMappings(mappings: MovementMapping[]): void {
  saveMappingsToDisk(mappings);
  mappingsCache = mappings.map((m) => ({ ...m }));
}

export function getKeyboardStatus(): KeyboardStatus {
  return {
    enabled: keyboardEnabled,
    activeMovement: holdState?.movement ?? null,
    heldKeys: holdState?.keys ?? [],
  };
}

export function setKeyboardEnabled(v: boolean): void {
  keyboardEnabled = v;
  if (!v) void releaseHeld();
}

export async function processPrediction(label: string, confidence: number): Promise<void> {
  if (!keyboardEnabled) return;

  if (label !== lastSeenLabel) {
    consecutiveFrames = 1;
    lastSeenLabel = label;
    if (holdState && holdState.movement !== label) await releaseHeld();
  } else {
    consecutiveFrames++;
  }

  const mapping = mappingsCache.find((m) => m.movement === label);
  if (!mapping || !mapping.enabled || confidence < mapping.confidenceMin) return;
  if (consecutiveFrames < config.keyboard.debounceFrames) return;

  if (mapping.mode === "tap") {
    if (consecutiveFrames === config.keyboard.debounceFrames) await fireTap(mapping.keys);
  } else {
    if (!holdState) await pressHold(mapping.keys, label);
  }
}

export async function releaseAllKeys(): Promise<void> {
  await releaseHeld();
}
