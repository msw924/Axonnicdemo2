/**
 * Recording catalog backed by PostgreSQL.
 * Walks the filesystem on every list/get call, upserts new/changed entries,
 * and removes rows for files that no longer exist.
 * Binary files stay on disk; the DB tracks their metadata.
 */

import * as fs from "fs";
import * as path from "path";
import { createHash } from "crypto";
import { config } from "./config.js";
import { dbListRecordings, dbUpsertRecording, dbDeleteRecordingsByRelativePaths, dbGetRecordingById } from "./db.js";
import type { RecordingDBRow } from "./db.js";

export type RecordingRow = {
  id: string;
  relativePath: string;
  filename: string;
  fileFormat: string;
  sampleRateHz: number | null;
  channelCount: number | null;
  totalSamples: number | null;
  trialId: string | null;
  uploadedAt: string;
  fileSizeBytes: number;
  mtimeMs: number;
};

const SUPPORTED_EXTENSIONS = new Set([".csv", ".npy", ".sig"]);

function makeStableId(relativePath: string): string {
  return createHash("sha1").update(relativePath).digest("hex").slice(0, 16);
}

function detectTrialId(relativePath: string): string | null {
  const match = relativePath.match(/PaPi\d+_\d+/);
  return match ? match[0] : null;
}

function parseCsvMetadata(filePath: string): { channelCount: number | null; totalSamples: number | null } {
  try {
    const text = fs.readFileSync(filePath, "utf-8");
    const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (lines.length === 0) return { channelCount: null, totalSamples: 0 };
    const firstCells = lines[0]!.split(",").map((cell) => cell.trim());
    let channelCount = firstCells.length;
    if (channelCount > 0) {
      const maybeLabelCell = firstCells[channelCount - 1]!;
      const maybeNumeric = Number(maybeLabelCell);
      if (Number.isNaN(maybeNumeric)) channelCount -= 1;
    }
    return { channelCount: Math.max(0, channelCount), totalSamples: lines.length };
  } catch {
    return { channelCount: null, totalSamples: null };
  }
}

function parseSigMetadata(filePath: string): {
  sampleRateHz: number;
  channelCount: number;
  totalSamples: number | null;
} {
  const stat = fs.statSync(filePath);
  const channelCount = 32;
  const bytesPerSampleAcrossChannels = channelCount * 2;
  const totalSamples = Math.floor(stat.size / bytesPerSampleAcrossChannels);
  return { sampleRateHz: 2048, channelCount, totalSamples };
}

function inferRecordingMetadata(filePath: string, ext: string): {
  sampleRateHz: number | null;
  channelCount: number | null;
  totalSamples: number | null;
} {
  if (ext === ".csv") {
    const csvMeta = parseCsvMetadata(filePath);
    return { sampleRateHz: null, channelCount: csvMeta.channelCount, totalSamples: csvMeta.totalSamples };
  }
  if (ext === ".sig") {
    const sigMeta = parseSigMetadata(filePath);
    return { sampleRateHz: sigMeta.sampleRateHz, channelCount: sigMeta.channelCount, totalSamples: sigMeta.totalSamples };
  }
  return { sampleRateHz: null, channelCount: null, totalSamples: null };
}

function walkFilesRecursively(rootDir: string): string[] {
  if (!fs.existsSync(rootDir)) return [];
  const results: string[] = [];
  const stack: string[] = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) { stack.push(fullPath); continue; }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!SUPPORTED_EXTENSIONS.has(ext)) continue;
      results.push(fullPath);
    }
  }
  return results;
}

function dbRowToRecordingRow(row: RecordingDBRow): RecordingRow {
  return {
    id: row.id,
    relativePath: row.relative_path,
    filename: row.filename,
    fileFormat: row.file_format,
    sampleRateHz: row.sample_rate_hz,
    channelCount: row.channel_count,
    totalSamples: row.total_samples,
    trialId: row.trial_id,
    uploadedAt: row.uploaded_at instanceof Date
      ? row.uploaded_at.toISOString()
      : String(row.uploaded_at),
    fileSizeBytes: Number(row.file_size_bytes),
    mtimeMs: Number(row.mtime_ms),
  };
}

export async function syncRecordingCatalogFromData(): Promise<RecordingRow[]> {
  const existingRows = await dbListRecordings();
  const existingByPath = new Map<string, RecordingDBRow>();
  for (const row of existingRows) {
    existingByPath.set(row.relative_path, row);
  }

  const files = walkFilesRecursively(config.dataDir);
  const seenPaths = new Set<string>();

  for (const fullPath of files) {
    const relativePath = path.relative(config.dataDir, fullPath).replace(/\\/g, "/");
    seenPaths.add(relativePath);
    const stat = fs.statSync(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const cached = existingByPath.get(relativePath);
    const shouldRecompute =
      !cached ||
      Number(cached.mtime_ms) !== stat.mtimeMs ||
      Number(cached.file_size_bytes) !== stat.size;

    const metadata = shouldRecompute
      ? inferRecordingMetadata(fullPath, ext)
      : { sampleRateHz: cached!.sample_rate_hz, channelCount: cached!.channel_count, totalSamples: cached!.total_samples };

    await dbUpsertRecording({
      id: makeStableId(relativePath),
      relativePath,
      filename: path.basename(fullPath),
      fileFormat: ext.replace(".", ""),
      sampleRateHz: metadata.sampleRateHz,
      channelCount: metadata.channelCount,
      totalSamples: metadata.totalSamples,
      trialId: detectTrialId(relativePath),
      fileSizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  }

  await dbDeleteRecordingsByRelativePaths(seenPaths);
  const updated = await dbListRecordings();
  return updated.map(dbRowToRecordingRow);
}

export async function listRecordings(): Promise<RecordingRow[]> {
  return syncRecordingCatalogFromData();
}

export async function getRecordingById(recordingId: string): Promise<RecordingRow | null> {
  // Sync first so the DB is current, then fetch
  await syncRecordingCatalogFromData();
  const row = await dbGetRecordingById(recordingId);
  return row ? dbRowToRecordingRow(row) : null;
}
