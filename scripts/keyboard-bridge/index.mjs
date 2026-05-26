/**
 * Axonnic Host Bridge
 *
 * Runs on the macOS HOST (outside Docker) and handles two jobs:
 *   1. mDNS advertisement — so the MEACS device can discover this machine
 *   2. Keyboard output — forwards key events from Docker to the macOS OS
 *
 * Setup (one-time):
 *   Grant Accessibility to Terminal in:
 *   System Settings → Privacy & Security → Accessibility
 *
 * Run:
 *   node scripts/keyboard-bridge/index.mjs
 */

import { execFile as execFileCb } from "child_process";
import { promisify } from "util";
import { spawn } from "child_process";

const execFile = promisify(execFileCb);

const API = process.env["AXONNIC_API"] ?? "http://localhost:5050";
const MEACS_PORT = parseInt(process.env["AXONNIC_MEACS_PORT"] ?? "45453", 10);
const MDNS_INSTANCE = process.env["AXONNIC_MDNS_INSTANCE"] ?? "meacs02";
const RECONNECT_MS = 2000;

// macOS virtual key codes (US keyboard layout)
const KEYCODE_MAP = {
  a: 0, b: 11, c: 8, d: 2, e: 14, f: 3, g: 5, h: 4, i: 34, j: 38, k: 40,
  l: 37, m: 46, n: 45, o: 31, p: 35, q: 12, r: 15, s: 1, t: 17, u: 32,
  v: 9, w: 13, x: 7, y: 16, z: 6,
  "0": 29, "1": 18, "2": 19, "3": 20, "4": 21, "5": 23, "6": 22, "7": 26, "8": 28, "9": 25,
  space: 49, return: 36, enter: 36, tab: 48, escape: 53, esc: 53, backspace: 51, delete: 51,
  up: 126, down: 125, left: 123, right: 124,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100,
  f9: 101, f10: 109, f11: 103, f12: 111,
};

const MODIFIER_MAP = {
  shift: "shift down", ctrl: "control down", control: "control down",
  alt: "option down", option: "option down", cmd: "command down", command: "command down",
};

function buildScript(keys, action) {
  const modifiers = [];
  const keyCodes = [];
  for (const k of keys) {
    const lower = k.toLowerCase().trim();
    if (MODIFIER_MAP[lower]) {
      modifiers.push(MODIFIER_MAP[lower]);
    } else {
      const code = KEYCODE_MAP[lower];
      if (code !== undefined) keyCodes.push(code);
    }
  }
  if (keyCodes.length === 0) return null;
  const modStr = modifiers.length > 0 ? ` using {${modifiers.join(", ")}}` : "";
  const verb = action === "tap" ? "key code" : `key ${action} key code`;
  const lines = keyCodes.map((code) => `${verb} ${code}${modStr}`);
  return `tell application "System Events"\n${lines.join("\n")}\nend tell`;
}

async function runOsascript(script) {
  try {
    await execFile("osascript", ["-e", script]);
  } catch (err) {
    console.warn("[keys] osascript error:", err.message);
  }
}

// Track held keys for clean shutdown
const heldKeys = new Set();

// ── mDNS advertisement ────────────────────────────────────────────────────────

function startMdns() {
  const args = ["-R", MDNS_INSTANCE, "_meacs_02._tcp", "local", String(MEACS_PORT)];
  const proc = spawn("dns-sd", args, { stdio: ["ignore", "pipe", "pipe"] });

  proc.stdout.on("data", (d) => {
    const line = d.toString().trim();
    if (line) console.log(`[mdns] ${line}`);
  });
  proc.stderr.on("data", (d) => {
    const line = d.toString().trim();
    if (line) console.log(`[mdns] ${line}`);
  });
  proc.on("error", (err) => {
    console.error(`[mdns] dns-sd error: ${err.message}`);
  });
  proc.on("exit", (code) => {
    console.warn(`[mdns] dns-sd exited (code ${code}), restarting in ${RECONNECT_MS}ms…`);
    setTimeout(startMdns, RECONNECT_MS);
  });

  console.log(`[mdns] Advertising ${MDNS_INSTANCE}._meacs_02._tcp.local → port ${MEACS_PORT}`);
  return proc;
}

// ── Keyboard bridge ───────────────────────────────────────────────────────────

// Track osascript in-flight per key to avoid stacking concurrent processes
const inFlight = new Set();

async function handleKeyEvent(event) {
  const keys = event.keys ?? [];
  if (keys.length === 0) return;

  if (event.type === "keydown") {
    const downScript = buildScript(keys, "down");
    if (!downScript) return;
    const key = keys.join("+");
    keys.forEach((k) => heldKeys.add(k.toLowerCase()));
    // Server sends repeated keydowns — fire osascript for each unless one is already
    // running for this key (skip rather than stack concurrent processes).
    if (!inFlight.has(key)) {
      inFlight.add(key);
      runOsascript(downScript).catch(() => {}).finally(() => inFlight.delete(key));
      console.log(`[keys] ▼ ${key}`);
    }
  } else if (event.type === "keyup") {
    const key = keys.join("+");
    keys.forEach((k) => heldKeys.delete(k.toLowerCase()));
    const upScript = buildScript(keys, "up");
    if (upScript) await runOsascript(upScript).catch(() => {});
    console.log(`[keys] ▲ ${key}`);
  }
}

async function connectKeyboard() {
  const url = `${API}/api/keyboard/stream`;
  console.log(`[keys] Connecting to ${url}…`);
  let res;
  try {
    res = await fetch(url);
  } catch (err) {
    console.warn(`[keys] Connection failed (${err.message}), retrying in ${RECONNECT_MS}ms…`);
    setTimeout(connectKeyboard, RECONNECT_MS);
    return;
  }

  if (!res.ok || !res.body) {
    console.warn(`[keys] HTTP ${res.status}, retrying…`);
    setTimeout(connectKeyboard, RECONNECT_MS);
    return;
  }

  console.log("[keys] Connected. Keyboard output ready.");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        let event;
        try { event = JSON.parse(line.slice(6)); } catch { continue; }
        if (event.type === "ping" || event.type === "connected") continue;
        try { await handleKeyEvent(event); } catch (err) {
          console.warn("[keys] Key event failed:", err.message);
        }
      }
    }
  } catch (err) {
    console.warn("[keys] Stream error:", err.message);
  }

  console.log(`[keys] Disconnected, retrying in ${RECONNECT_MS}ms…`);
  setTimeout(connectKeyboard, RECONNECT_MS);
}

// ── Cleanup ───────────────────────────────────────────────────────────────────

let mdnsProc = null;

process.on("SIGINT", async () => {
  console.log("\nShutting down…");
  if (mdnsProc) mdnsProc.kill();
  if (heldKeys.size > 0) {
    const script = buildScript([...heldKeys], "up");
    if (script) await runOsascript(script).catch(() => {});
  }
  process.exit(0);
});

// ── Start ─────────────────────────────────────────────────────────────────────

console.log("=== Axonnic Host Bridge ===");
console.log(`API: ${API}  |  MEACS port: ${MEACS_PORT}`);
console.log("macOS: grant Accessibility in System Settings → Privacy & Security → Accessibility\n");

mdnsProc = startMdns();
connectKeyboard();
