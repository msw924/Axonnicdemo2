/**
 * Terminal verification: pcapng -> extract TCP payload (Python/scapy) -> parseFrames + decodeFrame (same as live server).
 *
 * Run from project root:
 *   cd app-ts && npx tsx ../scripts/verify_meacs_stream.ts "../docs/wireshark capture.pcapng"
 */

import { readFileSync, mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { parseFrames } from "../app-ts/src/meacs-frames.ts";
import { decodeFrame, CHANNEL_COUNT, SAMPLE_RATE_HZ } from "../app-ts/src/meacs-decode.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

function loadBuffer(inputPath: string): Buffer {
  if (inputPath.endsWith(".pcapng") || inputPath.endsWith(".pcap")) {
    const tmpBin = join(root, "scripts/_scratch/_tcp_payload.bin");
    const py = spawnSync(
      "python3",
      [join(root, "scripts/extract_meacs_tcp_payload.py"), inputPath, tmpBin],
      { encoding: "utf-8" }
    );
    if (py.status !== 0) {
      process.stderr.write(py.stderr?.toString() ?? "");
      process.stderr.write(py.stdout?.toString() ?? "");
      process.exit(1);
    }
    process.stdout.write(py.stdout?.toString() ?? "");
    return readFileSync(tmpBin);
  }
  return readFileSync(inputPath);
}

function main(): void {
  const inputPath = process.argv[2];
  if (!inputPath) {
    process.stderr.write(
      "Usage: cd app-ts && npx tsx ../scripts/verify_meacs_stream.ts <capture.pcapng|stream.bin>\n"
    );
    process.exit(1);
  }

  const buf = loadBuffer(inputPath);
  let frameCount = 0;
  let totalSamples = 0;
  let minV = Number.POSITIVE_INFINITY;
  let maxV = Number.NEGATIVE_INFINITY;
  const ch1: number[] = [];

  for (const frame of parseFrames(buf)) {
    const { channels } = decodeFrame(frame.payload);
    const spc = channels[0]?.length ?? 0;
    if (spc <= 0) continue;
    frameCount += 1;
    totalSamples += spc;
    for (let c = 0; c < CHANNEL_COUNT; c++) {
      const row = channels[c] ?? [];
      for (const v of row) {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    const row0 = channels[0] ?? [];
    for (let i = 0; i < row0.length; i++) ch1.push(row0[i]!);
  }

  console.log("--- MEACS decode verification (TypeScript meacs-frames + meacs-decode) ---");
  console.log(`Input bytes: ${buf.length}`);
  console.log(`Sample rate (constant): ${SAMPLE_RATE_HZ} Hz`);
  console.log(`Channels: ${CHANNEL_COUNT}`);
  console.log(`Frames with >=1 decoded time-slice: ${frameCount}`);
  console.log(`Total per-channel samples accumulated: ${totalSamples}`);
  if (Number.isFinite(minV) && Number.isFinite(maxV)) {
    console.log(`Global min/max volts (all channels): ${minV} / ${maxV}`);
  } else {
    console.log("No decoded samples (check pcap filter or frame layout).");
  }
  if (ch1.length > 0) {
    const head = ch1.slice(0, Math.min(4096, ch1.length));
    console.log(`Ch1 first: ${ch1[0]}, Ch1 last in preview: ${head[head.length - 1]}`);
    mkdirSync(join(root, "scripts/_scratch"), { recursive: true });
    const csv = join(root, "scripts/_scratch/meacs_verify_ch1.csv");
    writeFileSync(csv, head.map((v) => String(v)).join("\n") + "\n");
    console.log(`Wrote ${csv} (${head.length} rows, one column = ch1 volts RTI)`);
    console.log("MATLAB: scripts/matlab/plot_meacs_verify.m");
  }
}

main();
