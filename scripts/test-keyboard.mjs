/**
 * Keyboard subsystem test — 5 actions, 2 seconds apart.
 * Run: node scripts/test-keyboard.mjs
 *
 * Checks Accessibility + API health first, then gives you time to
 * switch to a text editor before the keystrokes fire.
 */

import { execFile as execFileCb } from "child_process";
import { promisify } from "util";

const execFile = promisify(execFileCb);
const API = process.env.AXONNIC_API ?? "http://localhost:5050";
const GAP_MS = 2000;

const KEYCODE_MAP = { w: 13, a: 0, s: 1, d: 2, e: 14, space: 49 };

function pass(msg) { console.log(`  ✓  ${msg}`); }
function fail(msg) { console.log(`  ✗  ${msg}`); }
async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function osa(script) {
  try { await execFile("osascript", ["-e", script]); return null; }
  catch (err) { return err instanceof Error ? err.message : String(err); }
}

async function apiPost(path, body) {
  try {
    const res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Pre-flight checks (no keystrokes) ────────────────────────────────────────

console.log("\n═══ Axonnic keyboard test ═══\n");

// 1. Accessibility
process.stdout.write("Accessibility … ");
const permErr = await osa('tell application "System Events" to return "ok"');
if (permErr) {
  console.log("DENIED");
  console.log("  → System Settings → Privacy & Security → Accessibility → add Terminal");
  process.exit(1);
}
console.log("ok");

// 2. API reachable + keyboard enabled
process.stdout.write("API            … ");
const toggle = await apiPost("/api/keyboard/toggle", { enabled: true });
if (toggle.enabled !== true) { console.log("FAILED\n  → Is Docker running? (docker compose up --build)"); process.exit(1); }
console.log("ok  (keyboard output ON)");

// ── Countdown ────────────────────────────────────────────────────────────────

console.log("\n── 5 actions starting in 5 seconds — switch to TextEdit now! ──\n");
for (let i = 5; i >= 1; i--) {
  process.stdout.write(`  ${i}…`);
  await sleep(1000);
}
console.log("\n");

// ── Action runner ─────────────────────────────────────────────────────────────

const results = [];

async function action(label, fn) {
  process.stdout.write(`  ${label.padEnd(34)}`);
  const err = await fn();
  if (err) { console.log(`FAIL  ${err}`); results.push(false); }
  else      { console.log("ok");          results.push(true);  }
  await sleep(GAP_MS);
}

// Action 1 — direct tap W (osascript, no bridge needed)
await action("1/5  tap  W  (direct)", async () =>
  osa(`tell application "System Events"\nkey code ${KEYCODE_MAP.w}\nend tell`)
);

// Action 2 — direct tap S
await action("2/5  tap  S  (direct)", async () =>
  osa(`tell application "System Events"\nkey code ${KEYCODE_MAP.s}\nend tell`)
);

// Action 3 — hold W for 800ms then release
await action("3/5  hold W 800ms (direct)", async () => {
  const e = await osa(`tell application "System Events"\nkey down key code ${KEYCODE_MAP.w}\nend tell`);
  if (e) return e;
  await sleep(800);
  return osa(`tell application "System Events"\nkey up key code ${KEYCODE_MAP.w}\nend tell`);
});

// Action 4 — API simulate fist→W (goes through server SSE → bridge → osascript)
await action("4/5  API simulate fist→W", async () => {
  const r = await apiPost("/api/keyboard/simulate", { movement: "fist", confidence: 0.9, durationMs: 800 });
  return r.ok ? null : (r.error ?? JSON.stringify(r));
});

// Action 5 — API simulate random enabled movement
await action("5/5  API simulate random", async () => {
  const r = await apiPost("/api/keyboard/simulate", { random: true, durationMs: 800 });
  if (r.ok) { process.stdout.write(`(${r.movement})  `); return null; }
  return r.error ?? JSON.stringify(r);
});

// ── Summary ───────────────────────────────────────────────────────────────────

const passed = results.filter(Boolean).length;
console.log(`\n  ${passed}/5 passed`);
if (passed < 5) {
  console.log("\n  Actions 1-3 use osascript directly (no bridge needed).");
  console.log("  Actions 4-5 go through Docker SSE → bridge → osascript.");
  console.log("  If 4-5 fail but bridge isn't running, that's expected:");
  console.log("    node scripts/keyboard-bridge/index.mjs");
}
console.log();
