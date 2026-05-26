/**
 * PostgreSQL connection pool and schema migrations.
 * All persistent metadata (recordings, label segments, model artifacts) lives here.
 * Binary files (CSV, .sig, .onnx) stay on the filesystem; the DB tracks their metadata.
 */

import pg from "pg";
import * as fs from "fs";
import * as path from "path";
import { config } from "./config.js";

export const pool = new pg.Pool({
  host: config.db.host,
  port: config.db.port,
  database: config.db.name,
  user: config.db.user,
  password: config.db.password,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on("error", (err) => {
  console.error("Postgres pool error:", err.message);
});

// ─── Schema ──────────────────────────────────────────────────────────────────

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS recordings (
  id            TEXT      PRIMARY KEY,
  relative_path TEXT      NOT NULL UNIQUE,
  filename      TEXT      NOT NULL,
  file_format   TEXT      NOT NULL,
  sample_rate_hz REAL,
  channel_count  INTEGER,
  total_samples  INTEGER,
  trial_id       TEXT,
  uploaded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  file_size_bytes BIGINT   NOT NULL,
  mtime_ms        BIGINT   NOT NULL
);

CREATE TABLE IF NOT EXISTS label_segments (
  id           TEXT      PRIMARY KEY,
  source_path  TEXT      NOT NULL,
  start_sample INTEGER   NOT NULL,
  end_sample   INTEGER   NOT NULL,
  label        TEXT      NOT NULL,
  cropped_path TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS model_artifacts (
  id             TEXT      PRIMARY KEY,
  artifact_dir   TEXT      NOT NULL UNIQUE,
  onnx_path      TEXT      NOT NULL,
  meta_path      TEXT      NOT NULL,
  model_type     TEXT,
  feature_set    TEXT,
  n_features     INTEGER,
  num_channels   INTEGER,
  window_samples INTEGER,
  classes        TEXT[],
  trained_at     TIMESTAMPTZ,
  is_active      BOOLEAN   NOT NULL DEFAULT false
);
`;

// ─── Migrations ───────────────────────────────────────────────────────────────

export async function runMigrations(): Promise<void> {
  await pool.query(SCHEMA_SQL);
  console.log("DB migrations applied.");
  await seedLabelSegmentsFromJson();
}

/** One-time seed: read labelling.json into label_segments table if the table is empty. */
async function seedLabelSegmentsFromJson(): Promise<void> {
  const { rows } = await pool.query<{ count: string }>("SELECT COUNT(*) AS count FROM label_segments");
  if (parseInt(rows[0]!.count, 10) > 0) return;

  const jsonPath = path.join(config.dataDir, "labelling.json");
  if (!fs.existsSync(jsonPath)) return;

  let segments: Array<{
    id: string;
    sourcePath: string;
    startSample: number;
    endSample: number;
    label: string;
    croppedPath: string;
  }>;
  try {
    const raw = JSON.parse(fs.readFileSync(jsonPath, "utf-8")) as {
      segments?: unknown[];
    };
    segments = Array.isArray(raw.segments) ? (raw.segments as typeof segments) : [];
  } catch {
    return;
  }
  if (segments.length === 0) return;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const seg of segments) {
      await client.query(
        `INSERT INTO label_segments (id, source_path, start_sample, end_sample, label, cropped_path)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [seg.id, seg.sourcePath, seg.startSample, seg.endSample, seg.label, seg.croppedPath ?? null]
      );
    }
    await client.query("COMMIT");
    console.log(`DB seed: imported ${segments.length} label segments from labelling.json`);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("DB seed labelling.json failed:", (err as Error).message);
  } finally {
    client.release();
  }
}

// ─── Label segments ──────────────────────────────────────────────────────────

export interface LabelSegmentRow {
  id: string;
  source_path: string;
  start_sample: number;
  end_sample: number;
  label: string;
  cropped_path: string | null;
  created_at: Date;
}

export async function dbListLabelSegments(): Promise<LabelSegmentRow[]> {
  const { rows } = await pool.query<LabelSegmentRow>(
    "SELECT * FROM label_segments ORDER BY created_at ASC"
  );
  return rows;
}

export async function dbUpsertLabelSegment(seg: {
  id: string;
  sourcePath: string;
  startSample: number;
  endSample: number;
  label: string;
  croppedPath: string;
}): Promise<void> {
  // Fetch old cropped_path so we can unlink the file if it changed
  const prev = await pool.query<{ cropped_path: string | null }>(
    "SELECT cropped_path FROM label_segments WHERE id = $1",
    [seg.id]
  );
  const oldCroppedPath = prev.rows[0]?.cropped_path ?? null;

  await pool.query(
    `INSERT INTO label_segments (id, source_path, start_sample, end_sample, label, cropped_path)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET
       source_path  = EXCLUDED.source_path,
       start_sample = EXCLUDED.start_sample,
       end_sample   = EXCLUDED.end_sample,
       label        = EXCLUDED.label,
       cropped_path = EXCLUDED.cropped_path`,
    [seg.id, seg.sourcePath, seg.startSample, seg.endSample, seg.label, seg.croppedPath]
  );

  if (oldCroppedPath && oldCroppedPath !== seg.croppedPath) {
    const fullOld = path.join(config.dataDir, oldCroppedPath);
    if (fs.existsSync(fullOld)) {
      try { fs.unlinkSync(fullOld); } catch { /* ignore */ }
    }
  }
}

export async function dbDeleteLabelSegment(id: string): Promise<string[]> {
  const { rows } = await pool.query<{ cropped_path: string | null }>(
    "DELETE FROM label_segments WHERE id = $1 RETURNING cropped_path",
    [id]
  );
  return rows.map((r) => r.cropped_path).filter((p): p is string => p !== null);
}

// ─── Recordings ───────────────────────────────────────────────────────────────

export interface RecordingDBRow {
  id: string;
  relative_path: string;
  filename: string;
  file_format: string;
  sample_rate_hz: number | null;
  channel_count: number | null;
  total_samples: number | null;
  trial_id: string | null;
  uploaded_at: Date;
  file_size_bytes: number;
  mtime_ms: number;
}

export async function dbListRecordings(): Promise<RecordingDBRow[]> {
  const { rows } = await pool.query<RecordingDBRow>(
    "SELECT * FROM recordings ORDER BY mtime_ms DESC"
  );
  return rows;
}

export async function dbGetRecordingById(id: string): Promise<RecordingDBRow | null> {
  const { rows } = await pool.query<RecordingDBRow>(
    "SELECT * FROM recordings WHERE id = $1",
    [id]
  );
  return rows[0] ?? null;
}

export async function dbUpsertRecording(r: {
  id: string;
  relativePath: string;
  filename: string;
  fileFormat: string;
  sampleRateHz: number | null;
  channelCount: number | null;
  totalSamples: number | null;
  trialId: string | null;
  fileSizeBytes: number;
  mtimeMs: number;
}): Promise<void> {
  await pool.query(
    `INSERT INTO recordings
       (id, relative_path, filename, file_format, sample_rate_hz, channel_count,
        total_samples, trial_id, file_size_bytes, mtime_ms)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (id) DO UPDATE SET
       relative_path   = EXCLUDED.relative_path,
       filename        = EXCLUDED.filename,
       file_format     = EXCLUDED.file_format,
       sample_rate_hz  = EXCLUDED.sample_rate_hz,
       channel_count   = EXCLUDED.channel_count,
       total_samples   = EXCLUDED.total_samples,
       trial_id        = EXCLUDED.trial_id,
       file_size_bytes = EXCLUDED.file_size_bytes,
       mtime_ms        = EXCLUDED.mtime_ms`,
    [
      r.id, r.relativePath, r.filename, r.fileFormat,
      r.sampleRateHz, r.channelCount, r.totalSamples,
      r.trialId, r.fileSizeBytes, r.mtimeMs,
    ]
  );
}

export async function dbDeleteRecordingsByRelativePaths(
  keepPaths: Set<string>
): Promise<void> {
  if (keepPaths.size === 0) {
    await pool.query("DELETE FROM recordings");
    return;
  }
  await pool.query(
    "DELETE FROM recordings WHERE relative_path != ALL($1::text[])",
    [Array.from(keepPaths)]
  );
}

// ─── Model artifacts ──────────────────────────────────────────────────────────

export interface ModelArtifactRow {
  id: string;
  artifact_dir: string;
  onnx_path: string;
  meta_path: string;
  model_type: string | null;
  feature_set: string | null;
  n_features: number | null;
  num_channels: number | null;
  window_samples: number | null;
  classes: string[] | null;
  trained_at: Date | null;
  is_active: boolean;
}

export async function dbListModelArtifacts(): Promise<ModelArtifactRow[]> {
  const { rows } = await pool.query<ModelArtifactRow>(
    "SELECT * FROM model_artifacts ORDER BY trained_at DESC NULLS LAST"
  );
  return rows;
}

export async function dbUpsertModelArtifact(a: {
  id: string;
  artifactDir: string;
  onnxPath: string;
  metaPath: string;
  modelType: string | null;
  featureSet: string | null;
  nFeatures: number | null;
  numChannels: number | null;
  windowSamples: number | null;
  classes: string[] | null;
  trainedAt: Date | null;
}): Promise<void> {
  await pool.query(
    `INSERT INTO model_artifacts
       (id, artifact_dir, onnx_path, meta_path, model_type, feature_set,
        n_features, num_channels, window_samples, classes, trained_at, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,false)
     ON CONFLICT (id) DO UPDATE SET
       artifact_dir   = EXCLUDED.artifact_dir,
       onnx_path      = EXCLUDED.onnx_path,
       meta_path      = EXCLUDED.meta_path,
       model_type     = EXCLUDED.model_type,
       feature_set    = EXCLUDED.feature_set,
       n_features     = EXCLUDED.n_features,
       num_channels   = EXCLUDED.num_channels,
       window_samples = EXCLUDED.window_samples,
       classes        = EXCLUDED.classes,
       trained_at     = EXCLUDED.trained_at`,
    [
      a.id, a.artifactDir, a.onnxPath, a.metaPath,
      a.modelType, a.featureSet, a.nFeatures,
      a.numChannels, a.windowSamples, a.classes, a.trainedAt,
    ]
  );
}

export async function dbActivateModelArtifact(id: string): Promise<void> {
  await pool.query("UPDATE model_artifacts SET is_active = (id = $1)", [id]);
}

export async function dbGetActiveModelArtifact(): Promise<ModelArtifactRow | null> {
  const { rows } = await pool.query<ModelArtifactRow>(
    "SELECT * FROM model_artifacts WHERE is_active = true LIMIT 1"
  );
  return rows[0] ?? null;
}
