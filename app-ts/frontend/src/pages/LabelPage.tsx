import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StackedChannelCharts } from "@/components/StackedChannelCharts";
import { SegmentCropPreview } from "@/components/SegmentCropPreview";
import {
  DEFAULT_CHART_SCALING,
  VERTICAL_ZOOM_SLIDER_TICKS,
  Y_RANGE_MODES,
  formatVerticalZoomLabel,
  resolveSampleWindow,
  slider1000ToVerticalZoom,
  verticalZoomToSlider1000,
  verticalZoomToSliderPercent,
  type ChartScalingState,
  type YRangeMode,
} from "@/lib/chartScaling";
import { LOG_SCALE_MODES, logScaleLabel, type LogScaleMode } from "@/lib/signalTransform";
import {
  CANONICAL_MOVEMENTS,
  MOVEMENT_OTHER,
} from "@/lib/movementLabels";
import {
  filterSegmentsForGallery,
  trialIdFromSourcePath,
  TRIAL_ID_REGEX,
} from "@/lib/segmentViewerFilters";

import { api } from "@/lib/api";
const API = api("/api/label");
const NO_FILE = "__none__";
const NO_TRIAL = "__none_trial__";

const PADDING_PRESETS = [0, 2, 5, 10] as const;
const DEFAULT_DERIVED_PRE_WAIT_SEC = 5;
const DEFAULT_DERIVED_POST_WAIT_SEC = 5;
const DEFAULT_DERIVED_ANCHOR_SHIFT_SEC = 1;

type CompletionStatus = "neutral" | "none" | "partial" | "complete";

type CoverageCounts = {
  expectedCount: number;
  matchedCount: number;
  status: CompletionStatus;
};

function completionStatusFromCounts(matchedCount: number, expectedCount: number): CompletionStatus {
  if (expectedCount <= 0) return "neutral";
  if (matchedCount <= 0) return "none";
  if (matchedCount >= expectedCount) return "complete";
  return "partial";
}

function completionStatusTextClass(status: CompletionStatus): string {
  switch (status) {
    case "none":
      return "text-red-600 dark:text-red-400";
    case "partial":
      return "text-amber-600 dark:text-amber-400";
    case "complete":
      return "text-green-600 dark:text-green-400";
    default:
      return "";
  }
}

function minHorizontalSpanSamples(n: number): number {
  return Math.max(100, Math.floor(n * 0.005));
}

/** Visible span in samples for horizontal zoom slider (0 = full trace, 1000 = max zoom). */
function spanFromHorizontalZoomSlider(n: number, slider1000: number): number {
  if (n <= 1) return n;
  const minSpan = minHorizontalSpanSamples(n);
  if (slider1000 <= 0) return n;
  const t = slider1000 / 1000;
  const span = Math.round(n - t * (n - minSpan));
  return Math.max(minSpan, Math.min(n, span));
}

function horizontalZoomSliderFromSpan(n: number, span: number): number {
  if (n <= 1) return 0;
  const minSpan = minHorizontalSpanSamples(n);
  if (span >= n) return 0;
  const t = (n - span) / (n - minSpan);
  return Math.round(Math.min(1000, Math.max(0, t * 1000)));
}

type LabelFile = { path: string; name: string };

type LabelDataResponse = {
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

type LiveDemoEmgEntry = { relPath: string; displayName: string; isDA2: boolean };

type LiveDemoTrialCatalog = {
  trialId: string;
  trialDir: string;
  emgFiles: LiveDemoEmgEntry[];
  auxPath: string | null;
  preferredEmgRelPath: string | null;
  canPairDA: boolean;
};

type SegmentEntry = {
  id: string;
  sourcePath: string;
  startSample: number;
  endSample: number;
  label: string;
  croppedPath?: string;
};

type SegmentsManifest = { segments: SegmentEntry[] };

function yRangeModeLabel(m: YRangeMode): string {
  switch (m) {
    case "globalSymmetric":
      return "Global symmetric (max |y|)";
    case "globalMinMax":
      return "Global min / max";
    case "globalPeakToPeak":
      return "Global peak-to-peak";
    case "perChannelAuto":
      return "Per-channel auto";
    default:
      return m;
  }
}

export function LabelPage() {
  const [files, setFiles] = useState<LabelFile[]>([]);
  const [liveDemoCatalog, setLiveDemoCatalog] = useState<LiveDemoTrialCatalog[]>([]);
  const [trialLabelsAll, setTrialLabelsAll] = useState<Record<string, string[]>>({});
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [fileStatus, setFileStatus] = useState<string>("");
  const [fileError, setFileError] = useState(false);

  const [liveTrialId, setLiveTrialId] = useState<string>("");
  const [liveEmgPath, setLiveEmgPath] = useState<string>("");
  const [pairDa, setPairDa] = useState(false);
  const [useAuxOverlays, setUseAuxOverlays] = useState(true);
  const [derivedPreWaitSec, setDerivedPreWaitSec] = useState(DEFAULT_DERIVED_PRE_WAIT_SEC);
  const [derivedPostWaitSec, setDerivedPostWaitSec] = useState(DEFAULT_DERIVED_POST_WAIT_SEC);
  const [derivedAnchorShiftSec, setDerivedAnchorShiftSec] = useState(
    DEFAULT_DERIVED_ANCHOR_SHIFT_SEC
  );

  const [labelData, setLabelData] = useState<LabelDataResponse | null>(null);
  const [currentPath, setCurrentPath] = useState<string | null>(null);
  /** Paths to POST on save (one or two for dual DA). */
  const [saveSourcePaths, setSaveSourcePaths] = useState<string[]>([]);
  const [currentTotalSamples, setCurrentTotalSamples] = useState(0);

  const [segmentStart, setSegmentStart] = useState<number | null>(null);
  const [segmentEnd, setSegmentEnd] = useState<number | null>(null);
  const [hoverSample, setHoverSample] = useState<number | null>(null);
  /** 0 = full horizontal range; 1000 = max zoom (narrowest window). */
  const [horizontalZoomSlider, setHorizontalZoomSlider] = useState(0);

  const segmentSliderRafRef = useRef<number | null>(null);
  const pendingSegmentSliderRef = useRef<{ start?: number; end?: number } | null>(null);
  const labelDataFetchAbortRef = useRef<AbortController | null>(null);

  const [movementChoice, setMovementChoice] = useState<string>(CANONICAL_MOVEMENTS[0]);
  const [canonicalLabels, setCanonicalLabels] = useState<readonly string[]>(CANONICAL_MOVEMENTS);
  const [customLabel, setCustomLabel] = useState("");

  const [saveStatus, setSaveStatus] = useState("");
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [overwriteOpen, setOverwriteOpen] = useState(false);
  const [conflictPath, setConflictPath] = useState("");
  const [pendingSaveQueue, setPendingSaveQueue] = useState<string[] | null>(null);

  const [segments, setSegments] = useState<SegmentEntry[]>([]);
  /** `"all"` or a live-demo `PaPi…` trial id; syncs when `liveTrialId` is set */
  const [galleryTrialScope, setGalleryTrialScope] = useState<"all" | string>("all");
  const [chartScaling, setChartScaling] = useState<ChartScalingState>(DEFAULT_CHART_SCALING);

  const [minSegmentSamples, setMinSegmentSamples] = useState(256);
  const [fileFilter, setFileFilter] = useState("");

  const [sampleFromInput, setSampleFromInput] = useState("");
  const [sampleToInput, setSampleToInput] = useState("");

  const channelsPanelRef = useRef<HTMLDivElement>(null);
  const [chartFullscreen, setChartFullscreen] = useState(false);

  useEffect(() => {
    const onFs = () => setChartFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleChannelsFullscreen = useCallback(() => {
    const el = channelsPanelRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen().catch(() => {});
    } else {
      void document.exitFullscreen();
    }
  }, []);

  const trialOverlay = useMemo(() => {
    if (liveTrialId && trialLabelsAll[liveTrialId]?.length) {
      return { trialId: liveTrialId, labels: trialLabelsAll[liveTrialId] };
    }
    const pathSrc = saveSourcePaths[0] ?? selectedPath;
    const match = pathSrc && pathSrc.match(TRIAL_ID_REGEX);
    const trialId = match ? match[0] : null;
    const labels = trialId ? trialLabelsAll[trialId] : undefined;
    if (labels && labels.length) return { trialId, labels };
    return null;
  }, [liveTrialId, saveSourcePaths, selectedPath, trialLabelsAll]);

  const selectedLiveTrial = useMemo(
    () => liveDemoCatalog.find((t) => t.trialId === liveTrialId) ?? null,
    [liveDemoCatalog, liveTrialId]
  );

  const expectedLabelsByTrialId = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const [trialId, labels] of Object.entries(trialLabelsAll)) {
      out.set(trialId, new Set(labels));
    }
    return out;
  }, [trialLabelsAll]);

  const expectedLabelsBySourcePath = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const trial of liveDemoCatalog) {
      const expectedLabels = expectedLabelsByTrialId.get(trial.trialId);
      if (!expectedLabels || expectedLabels.size === 0) continue;
      for (const emg of trial.emgFiles) {
        out.set(emg.relPath, expectedLabels);
      }
    }
    return out;
  }, [liveDemoCatalog, expectedLabelsByTrialId]);

  const observedRequiredLabelsBySourcePath = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const segment of segments) {
      const trialId = trialIdFromSourcePath(segment.sourcePath);
      if (!trialId) continue;
      const expectedLabels = expectedLabelsByTrialId.get(trialId);
      if (!expectedLabels || expectedLabels.size === 0 || !expectedLabels.has(segment.label)) continue;
      const bucket = out.get(segment.sourcePath) ?? new Set<string>();
      bucket.add(segment.label);
      out.set(segment.sourcePath, bucket);
    }
    return out;
  }, [segments, expectedLabelsByTrialId]);

  const fileCoverageBySourcePath = useMemo(() => {
    const out = new Map<string, CoverageCounts>();
    for (const [sourcePath, expectedLabels] of expectedLabelsBySourcePath.entries()) {
      const observedLabels = observedRequiredLabelsBySourcePath.get(sourcePath);
      let matchedCount = 0;
      for (const label of expectedLabels) {
        if (observedLabels?.has(label)) matchedCount += 1;
      }
      const expectedCount = expectedLabels.size;
      out.set(sourcePath, {
        expectedCount,
        matchedCount,
        status: completionStatusFromCounts(matchedCount, expectedCount),
      });
    }
    return out;
  }, [expectedLabelsBySourcePath, observedRequiredLabelsBySourcePath]);

  const trialStatusByTrialId = useMemo(() => {
    const out = new Map<string, CompletionStatus>();
    for (const trial of liveDemoCatalog) {
      let expectedTotal = 0;
      let matchedTotal = 0;
      for (const emg of trial.emgFiles) {
        const coverage = fileCoverageBySourcePath.get(emg.relPath);
        if (!coverage) continue;
        expectedTotal += coverage.expectedCount;
        matchedTotal += coverage.matchedCount;
      }
      out.set(trial.trialId, completionStatusFromCounts(matchedTotal, expectedTotal));
    }
    return out;
  }, [liveDemoCatalog, fileCoverageBySourcePath]);

  useEffect(() => {
    if (liveTrialId) setGalleryTrialScope(liveTrialId);
  }, [liveTrialId]);

  const galleryTrialForFilter = useMemo(() => {
    if (galleryTrialScope === "all") return null;
    return liveDemoCatalog.find((t) => t.trialId === galleryTrialScope) ?? null;
  }, [galleryTrialScope, liveDemoCatalog]);

  const filteredGallerySegments = useMemo(
    () =>
      filterSegmentsForGallery(segments, {
        trialScope: galleryTrialScope,
        liveEmgPath,
        selectedLiveTrial: galleryTrialForFilter,
      }),
    [segments, galleryTrialScope, liveEmgPath, galleryTrialForFilter]
  );

  const filteredRawFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) => f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q)
    );
  }, [files, fileFilter]);

  const overlaySourcePaths = useMemo(() => {
    if (saveSourcePaths.length > 0) return saveSourcePaths;
    if (currentPath) return [currentPath];
    return [];
  }, [saveSourcePaths, currentPath]);

  const savedSegmentRangesForChart = useMemo(() => {
    if (overlaySourcePaths.length === 0) return [];
    const allowed = new Set(overlaySourcePaths);
    return segments
      .filter((s) => allowed.has(s.sourcePath))
      .map((s) => ({ start: s.startSample, end: s.endSample }));
  }, [segments, overlaySourcePaths]);

  const segmentSpanSamples = useMemo(() => {
    if (segmentStart == null || segmentEnd == null) return 0;
    return Math.abs(segmentEnd - segmentStart);
  }, [segmentStart, segmentEnd]);

  const segmentShorterThanTraining =
    segmentSpanSamples > 0 && segmentSpanSamples < minSegmentSamples;

  const loadedLiveDemoEmgSig = useMemo(
    () => saveSourcePaths.some((p) => /_EMG_raw\.sig$/i.test(p)),
    [saveSourcePaths]
  );
  const derivedTimingOverrides = useMemo(
    () => ({
      preWaitSec: derivedPreWaitSec,
      postWaitSec: derivedPostWaitSec,
      anchorShiftSec: derivedAnchorShiftSec,
    }),
    [derivedPreWaitSec, derivedPostWaitSec, derivedAnchorShiftSec]
  );
  const derivedTimingOverrideActive = useMemo(
    () =>
      derivedPreWaitSec !== DEFAULT_DERIVED_PRE_WAIT_SEC ||
      derivedPostWaitSec !== DEFAULT_DERIVED_POST_WAIT_SEC ||
      derivedAnchorShiftSec !== DEFAULT_DERIVED_ANCHOR_SHIFT_SEC,
    [derivedPreWaitSec, derivedPostWaitSec, derivedAnchorShiftSec]
  );

  const showAuxOverlayToggle = Boolean(selectedLiveTrial?.auxPath || loadedLiveDemoEmgSig);

  const auxChartCaption = useMemo(() => {
    if (labelData?.timeBase !== "seconds") return null;
    const markerCount = labelData.movementStartMarkers?.length ?? 0;
    const manualCount =
      labelData.movementStartMarkers?.filter((m) => m.source === "manual").length ?? 0;
    const derivedCount = markerCount - manualCount;
    const pulse = useAuxOverlays ? labelData.auxPulse : null;
    if (!useAuxOverlays && markerCount === 0) return null;
    const overrideSuffix = derivedTimingOverrideActive
      ? " Session timing override is active."
      : "";
    if (pulse && markerCount > 0) {
      if (manualCount > 0 && derivedCount === 0) {
        return `Overlays: red dotted = AUX pulse (${pulse.startSec.toFixed(2)}–${pulse.endSec.toFixed(2)} s); grey lines = ${markerCount} movement starts from data/live_demo/manual_windows.csv.${overrideSuffix}`;
      }
      if (derivedCount > 0 && manualCount === 0) {
        return `Overlays: red dotted = AUX pulse (${pulse.startSec.toFixed(2)}–${pulse.endSec.toFixed(2)} s); grey dashed lines = ${markerCount} derived movement starts from AUX + trial order.${overrideSuffix}`;
      }
      return `Overlays: red dotted = AUX pulse (${pulse.startSec.toFixed(2)}–${pulse.endSec.toFixed(2)} s); grey lines = ${manualCount} manual starts + ${derivedCount} derived starts.${overrideSuffix}`;
    }
    if (pulse) {
      return `Overlays: red dotted = AUX pulse (${pulse.startSec.toFixed(2)}–${pulse.endSec.toFixed(2)} s). Movement start guides appear when manual windows or derived trial timing is available.${overrideSuffix}`;
    }
    if (markerCount > 0) {
      if (manualCount > 0 && derivedCount === 0) {
        return `Overlays: grey lines = ${markerCount} manual movement starts from data/live_demo/manual_windows.csv. Turn on “Use AUX overlays” for the red AUX span when …_AUX1_raw.sig exists.${overrideSuffix}`;
      }
      if (derivedCount > 0 && manualCount === 0) {
        return `Overlays: grey dashed lines = ${markerCount} derived movement starts from AUX + trial order. Turn on “Use AUX overlays” to show the red AUX span.${overrideSuffix}`;
      }
      return `Overlays: grey lines = ${manualCount} manual starts + ${derivedCount} derived starts. Turn on “Use AUX overlays” for the red AUX span.${overrideSuffix}`;
    }
    return `Turn on “Use AUX overlays” for the red AUX span (…_AUX1_raw.sig). Start guides use manual windows when present, otherwise AUX + trial order fallback.${overrideSuffix}`;
  }, [labelData, useAuxOverlays, derivedTimingOverrideActive]);

  const liveDemoStackOverlayActive = useMemo(() => {
    if (labelData?.timeBase !== "seconds" || !labelData.sampleRateHz || labelData.sampleRateHz <= 0) {
      return false;
    }
    const markerCount = labelData.movementStartMarkers?.length ?? 0;
    return markerCount > 0 || useAuxOverlays;
  }, [labelData?.timeBase, labelData?.sampleRateHz, labelData?.movementStartMarkers?.length, useAuxOverlays]);

  const loadFilesAndTrialLabels = useCallback(() => {
    const filesPromise = fetch(`${API}/files`).then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      return r.json() as Promise<LabelFile[]>;
    });
    const labelsPromise = fetch(`${API}/trial-labels`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})) as Promise<Record<string, string[]>>;
    const catalogPromise = fetch(`${API}/live-demo-catalog`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []) as Promise<LiveDemoTrialCatalog[]>;
    Promise.all([filesPromise, labelsPromise, catalogPromise])
      .then(([fileList, labels, catalog]) => {
        setTrialLabelsAll(labels || {});
        setLiveDemoCatalog(Array.isArray(catalog) ? catalog : []);
        setFiles(fileList);
        if (fileList.length === 0 && (!catalog || catalog.length === 0)) {
          setFileStatus("Put CSV or NPY files in data/raw/ or add live_demo PaPi trials");
          setFileError(false);
        }
      })
      .catch((e: Error) => {
        setFileStatus(`Failed to list files: ${e.message}`);
        setFileError(true);
      });
  }, []);

  const refreshSegments = useCallback(() => {
    fetch(`${API}/segments`)
      .then((r) => r.json())
      .then((m: SegmentsManifest) => setSegments(m.segments || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadFilesAndTrialLabels();
    refreshSegments();
  }, [loadFilesAndTrialLabels, refreshSegments]);

  useEffect(() => {
    fetch(`${API}/config`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          cfg: {
            minSegmentSamples?: number;
            liveDemoPreWaitSec?: number;
            liveDemoPostWaitSec?: number;
            liveDemoDerivedAnchorShiftSec?: number;
          } | null
        ) => {
          if (cfg && typeof cfg.minSegmentSamples === "number" && cfg.minSegmentSamples > 0) {
            setMinSegmentSamples(cfg.minSegmentSamples);
          }
          if (cfg && typeof cfg.liveDemoPreWaitSec === "number" && cfg.liveDemoPreWaitSec >= 0) {
            setDerivedPreWaitSec(cfg.liveDemoPreWaitSec);
          }
          if (cfg && typeof cfg.liveDemoPostWaitSec === "number" && cfg.liveDemoPostWaitSec >= 0) {
            setDerivedPostWaitSec(cfg.liveDemoPostWaitSec);
          }
          if (
            cfg &&
            typeof cfg.liveDemoDerivedAnchorShiftSec === "number" &&
            Number.isFinite(cfg.liveDemoDerivedAnchorShiftSec)
          ) {
            setDerivedAnchorShiftSec(cfg.liveDemoDerivedAnchorShiftSec);
          }
        }
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/labels")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { labels?: string[] } | null) => {
        if (Array.isArray(data?.labels) && data.labels.length > 0) {
          setCanonicalLabels(data.labels);
          setMovementChoice(data.labels[0]);
        }
      })
      .catch(() => {});
  }, []);

  const resetChartAfterLoad = useCallback(() => {
    setSegmentStart(null);
    setSegmentEnd(null);
    setHoverSample(null);
    setMovementChoice(canonicalLabels[0] ?? CANONICAL_MOVEMENTS[0]);
    setCustomLabel("");
    setSaveStatus("");
    setSaveError(false);
    setChartScaling(DEFAULT_CHART_SCALING);
    setSampleFromInput("");
    setSampleToInput("");
    setHorizontalZoomSlider(0);
  }, [canonicalLabels]);

  const fetchLabelData = useCallback(
    async (
      path1: string,
      path2: string | null,
      meta: {
        savePaths: string[];
        displayPath: string;
        useAuxForRequest: boolean;
        derivedTimingOverrides?: {
          preWaitSec: number;
          postWaitSec: number;
          anchorShiftSec: number;
        };
      }
    ) => {
      labelDataFetchAbortRef.current?.abort();
      const ac = new AbortController();
      labelDataFetchAbortRef.current = ac;
      setFileStatus("Loading… (large files may take a moment)");
      setFileError(false);
      const params = new URLSearchParams();
      params.set("path", path1);
      if (path2) params.set("path2", path2);
      params.set("useAux", meta.useAuxForRequest ? "true" : "false");
      if (meta.derivedTimingOverrides) {
        params.set("derivedPreWaitSec", String(meta.derivedTimingOverrides.preWaitSec));
        params.set("derivedPostWaitSec", String(meta.derivedTimingOverrides.postWaitSec));
        params.set("derivedAnchorShiftSec", String(meta.derivedTimingOverrides.anchorShiftSec));
      }
      try {
        const r = await fetch(`${API}/data?${params.toString()}`, { signal: ac.signal });
        const data = (await r.json()) as LabelDataResponse & { error?: string };
        if (!r.ok) throw new Error(data.error || r.statusText);
        if (labelDataFetchAbortRef.current !== ac) return;
        setCurrentPath(meta.displayPath);
        setSaveSourcePaths(meta.savePaths);
        setCurrentTotalSamples(data.totalSamples);
        setLabelData(data);
        resetChartAfterLoad();
        let msg = `${data.totalSamples} samples`;
        if (data.samplesPerChannel < data.totalSamples) {
          msg = `${data.totalSamples} samples (loaded ${data.samplesPerChannel})`;
        }
        if (data.liveDemoWarning) msg += ` — ${data.liveDemoWarning}`;
        setFileStatus(msg);
      } catch (e: unknown) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        if (e instanceof Error && e.name === "AbortError") return;
        const err = e instanceof Error ? e : new Error(String(e));
        if (labelDataFetchAbortRef.current === ac) {
          setFileStatus(`Load failed: ${err.message}`);
          setFileError(true);
          setLabelData(null);
          setCurrentPath(null);
          setSaveSourcePaths([]);
        }
      }
    },
    [resetChartAfterLoad]
  );

  const onUseAuxOverlaysChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const checked = e.target.checked;
      setUseAuxOverlays(checked);
      if (saveSourcePaths.length === 0) return;
      const p0 = saveSourcePaths[0];
      if (!p0) return;
      const path2 = saveSourcePaths.length >= 2 ? saveSourcePaths[1] : null;
      const displayPath = path2 ? `${p0} + ${path2}` : p0;
      void fetchLabelData(p0, path2, {
        savePaths: [...saveSourcePaths],
        displayPath,
        useAuxForRequest: checked,
        derivedTimingOverrides,
      });
    },
    [saveSourcePaths, fetchLabelData, derivedTimingOverrides]
  );

  const loadFileData = useCallback(
    (path: string) => {
      if (!path) {
        setLabelData(null);
        setCurrentPath(null);
        setSaveSourcePaths([]);
        setCurrentTotalSamples(0);
        setSegmentStart(null);
        setSegmentEnd(null);
        setHoverSample(null);
        setChartScaling(DEFAULT_CHART_SCALING);
        setSampleFromInput("");
        setSampleToInput("");
        setHorizontalZoomSlider(0);
        return;
      }
      setLiveTrialId("");
      setPairDa(false);
      setLiveEmgPath("");
      void fetchLabelData(path, null, {
        savePaths: [path],
        displayPath: path,
        useAuxForRequest: useAuxOverlays,
        derivedTimingOverrides,
      });
    },
    [fetchLabelData, useAuxOverlays, derivedTimingOverrides]
  );

  const applyLiveDemoLoad = useCallback(
    (
      trial: LiveDemoTrialCatalog,
      emgPath: string,
      pair: boolean,
      useAuxForRequest: boolean
    ) => {
      const da1 = trial.emgFiles.find((f) => f.relPath.includes("M02DA1"))?.relPath;
      const da2 = trial.emgFiles.find((f) => f.isDA2 || f.relPath.includes("M02DA2"))?.relPath;
      if (pair && da1 && da2) {
        const [p1, p2] = da1 < da2 ? [da1, da2] : [da2, da1];
        void fetchLabelData(p1, p2, {
          savePaths: [p1, p2],
          displayPath: `${p1} + ${p2}`,
          useAuxForRequest,
          derivedTimingOverrides,
        });
        return;
      }
      void fetchLabelData(emgPath, null, {
        savePaths: [emgPath],
        displayPath: emgPath,
        useAuxForRequest,
        derivedTimingOverrides,
      });
    },
    [fetchLabelData, derivedTimingOverrides]
  );

  const onLiveTrialSelect = useCallback(
    (trialId: string) => {
      if (!trialId) {
        setLiveTrialId("");
        setLiveEmgPath("");
        setPairDa(false);
        setSelectedPath(NO_FILE);
        return;
      }
      const trial = liveDemoCatalog.find((t) => t.trialId === trialId);
      if (!trial) return;
      setLiveTrialId(trialId);
      const pref = trial.preferredEmgRelPath ?? trial.emgFiles[0]?.relPath ?? "";
      setLiveEmgPath(pref);
      setUseAuxOverlays(trial.auxPath != null);
      setPairDa(false);
      setSelectedPath(NO_FILE);
      if (pref) applyLiveDemoLoad(trial, pref, false, trial.auxPath != null);
    },
    [liveDemoCatalog, applyLiveDemoLoad]
  );

  const onLiveEmgSelect = useCallback(
    (emgPath: string) => {
      setLiveEmgPath(emgPath);
      const trial = selectedLiveTrial;
      if (trial && emgPath && !pairDa) {
        applyLiveDemoLoad(trial, emgPath, false, useAuxOverlays);
      }
    },
    [selectedLiveTrial, pairDa, applyLiveDemoLoad, useAuxOverlays]
  );

  const onPairDaChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const checked = e.target.checked;
      setPairDa(checked);
      const trial = selectedLiveTrial;
      if (!trial || !liveEmgPath) return;
      const da1 = trial.emgFiles.find((f) => f.relPath.includes("M02DA1"))?.relPath;
      const da2 = trial.emgFiles.find((f) => f.isDA2 || f.relPath.includes("M02DA2"))?.relPath;
      if (checked && da1 && da2) {
        applyLiveDemoLoad(trial, liveEmgPath, true, useAuxOverlays);
      } else if (!checked) {
        applyLiveDemoLoad(trial, liveEmgPath, false, useAuxOverlays);
      }
    },
    [selectedLiveTrial, liveEmgPath, applyLiveDemoLoad, useAuxOverlays]
  );

  useEffect(() => {
    const trial = selectedLiveTrial;
    if (!trial || !liveEmgPath) return;
    applyLiveDemoLoad(trial, liveEmgPath, pairDa, useAuxOverlays);
  }, [
    selectedLiveTrial,
    liveEmgPath,
    pairDa,
    useAuxOverlays,
    derivedPreWaitSec,
    derivedPostWaitSec,
    derivedAnchorShiftSec,
    applyLiveDemoLoad,
  ]);

  const onSelectFile = (value: string) => {
    const path = value === NO_FILE ? "" : value;
    setSelectedPath(path);
    setLiveTrialId("");
    setLiveEmgPath("");
    setPairDa(false);
    loadFileData(path);
  };

  const selectingEnd = segmentStart !== null && segmentEnd === null;

  const onHorizontalPanDelta = useCallback((deltaSamples: number) => {
    if (deltaSamples === 0) return;
    const n = labelData?.samplesPerChannel ?? 0;
    if (n <= 0) return;
    setChartScaling((prev) => {
      const { start, end } = resolveSampleWindow(n, prev.sampleWindowMin, prev.sampleWindowMax);
      const span = end - start + 1;
      if (span >= n) return prev;
      let newStart = start + deltaSamples;
      let newEnd = newStart + span - 1;
      if (newStart < 0) {
        newStart = 0;
        newEnd = span - 1;
      }
      if (newEnd > n - 1) {
        newEnd = n - 1;
        newStart = Math.max(0, newEnd - span + 1);
      }
      return { ...prev, sampleWindowMin: newStart, sampleWindowMax: newEnd };
    });
  }, [labelData?.samplesPerChannel]);

  const onHorizontalZoomSliderChange = useCallback(
    (slider1000: number) => {
      setHorizontalZoomSlider(slider1000);
      const n = labelData?.samplesPerChannel ?? 0;
      if (n <= 0) return;
      const span = spanFromHorizontalZoomSlider(n, slider1000);
      setChartScaling((prev) => {
        if (span >= n) {
          return { ...prev, sampleWindowMin: null, sampleWindowMax: null };
        }
        const { start, end } = resolveSampleWindow(n, prev.sampleWindowMin, prev.sampleWindowMax);
        const center = Math.floor((start + end) / 2);
        let newStart = center - Math.floor(span / 2);
        let newEnd = newStart + span - 1;
        if (newStart < 0) {
          newStart = 0;
          newEnd = span - 1;
        }
        if (newEnd > n - 1) {
          newEnd = n - 1;
          newStart = Math.max(0, newEnd - span + 1);
        }
        return { ...prev, sampleWindowMin: newStart, sampleWindowMax: newEnd };
      });
    },
    [labelData?.samplesPerChannel]
  );

  const segmentRangeText = useMemo(() => {
    const fs = labelData?.sampleRateHz;
    const showSec = labelData?.timeBase === "seconds" && fs && fs > 0;
    if (segmentStart == null) {
      return "Click the chart for start, move for preview, click again for end. When zoomed, drag horizontally, swipe left/right, or scroll horizontally (trackpad or Shift+scroll) to pan along time. Horizontal zoom magnifies time. Esc clears; Ctrl/Cmd+Enter saves when a segment is ready.";
    }
    if (segmentEnd == null) {
      return showSec
        ? `Start: sample ${segmentStart} (${(segmentStart / fs!).toFixed(3)} s) — move the pointer, then click to set end`
        : `Start: sample ${segmentStart} — move the pointer, then click to set end`;
    }
    const span = segmentEnd - segmentStart;
    const shortcuts =
      " Ctrl/Cmd+Enter saves; Esc clears; Shift+←/→ nudges start; Alt+←/→ nudges end (half-open range: exported length = end − start).";
    return showSec
      ? `Segment: samples ${segmentStart}–${segmentEnd} (${span} samples, ${(segmentStart / fs!).toFixed(3)}–${(segmentEnd / fs!).toFixed(3)} s).${shortcuts}`
      : `Segment: sample ${segmentStart} to ${segmentEnd} (${span} samples).${shortcuts}`;
  }, [segmentStart, segmentEnd, labelData?.timeBase, labelData?.sampleRateHz]);

  const flushSegmentSliders = useCallback(() => {
    segmentSliderRafRef.current = null;
    const p = pendingSegmentSliderRef.current;
    pendingSegmentSliderRef.current = null;
    if (!p) return;
    if (p.start !== undefined && p.end !== undefined) {
      const lo = Math.min(p.start, p.end);
      const hi = Math.max(p.start, p.end);
      setSegmentStart(lo);
      setSegmentEnd(hi);
      return;
    }
    if (p.start !== undefined) {
      const s = p.start;
      setSegmentStart(s);
      setSegmentEnd((e) => (e === null ? null : Math.max(e, s)));
    }
    if (p.end !== undefined) {
      const end = p.end;
      setSegmentEnd(end);
      setSegmentStart((s) => (s === null ? null : Math.min(s, end)));
    }
  }, []);

  const scheduleSegmentSliderFlush = useCallback(() => {
    if (segmentSliderRafRef.current === null) {
      segmentSliderRafRef.current = requestAnimationFrame(flushSegmentSliders);
    }
  }, [flushSegmentSliders]);

  const onSampleClick = useCallback(
    (sampleIndex: number) => {
      if (segmentStart !== null && segmentEnd === null) {
        let end = sampleIndex;
        let start = segmentStart;
        if (end < start) [start, end] = [end, start];
        setSegmentStart(start);
        setSegmentEnd(end);
        setHoverSample(null);
        return;
      }
      setSegmentStart(sampleIndex);
      setSegmentEnd(null);
      setHoverSample(sampleIndex);
    },
    [segmentStart, segmentEnd]
  );

  const onSampleHover = useCallback(
    (sampleIndex: number | null) => {
      if (!selectingEnd) return;
      setHoverSample(sampleIndex);
    },
    [selectingEnd]
  );

  useEffect(() => {
    const typingInField = (): boolean => {
      const el = document.activeElement;
      if (!el || !(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") return true;
      if (tag === "INPUT") {
        const t = (el as HTMLInputElement).type;
        if (t === "button" || t === "checkbox" || t === "radio" || t === "range") return false;
        return true;
      }
      if (el.isContentEditable) return true;
      return false;
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSegmentStart(null);
        setSegmentEnd(null);
        setHoverSample(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        if (typingInField()) return;
        e.preventDefault();
        if (canSaveRef.current) void runSaveRef.current(false);
        return;
      }
      if (typingInField()) return;
      const n = labelData?.samplesPerChannel ?? 0;
      if (n <= 0) return;
      if (e.shiftKey && !e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        if (segmentStart == null || segmentEnd == null) return;
        e.preventDefault();
        const delta = e.key === "ArrowRight" ? 1 : -1;
        setSegmentStart((s) => {
          if (s == null) return s;
          return Math.min(n - 1, Math.max(0, s + delta));
        });
        return;
      }
      if (e.altKey && !e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        if (segmentStart == null || segmentEnd == null) return;
        e.preventDefault();
        const delta = e.key === "ArrowRight" ? 1 : -1;
        setSegmentEnd((end) => {
          if (end == null) return end;
          return Math.min(n - 1, Math.max(0, end + delta));
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [labelData?.samplesPerChannel, segmentStart, segmentEnd]);

  const segmentHighlight = useMemo(() => {
    if (segmentStart == null) {
      return { start: null, end: null } as const;
    }
    if (segmentEnd == null) {
      const hi = hoverSample ?? segmentStart;
      return { start: segmentStart, end: hi };
    }
    return { start: segmentStart, end: segmentEnd };
  }, [segmentStart, segmentEnd, hoverSample]);

  const movementValid =
    movementChoice !== MOVEMENT_OTHER || customLabel.trim().length > 0;

  const pathsForSave =
    saveSourcePaths.length > 0 ? saveSourcePaths : currentPath ? [currentPath] : [];

  const canSave =
    segmentStart != null &&
    segmentEnd != null &&
    !saving &&
    movementValid &&
    pathsForSave.length > 0;

  const canSaveRef = useRef(canSave);
  const runSaveRef = useRef<(overwriteFirst: boolean) => Promise<void>>(async () => {});
  useEffect(() => {
    canSaveRef.current = canSave;
  }, [canSave]);

  const runSave = useCallback(
    async (overwriteFirst: boolean) => {
      if (segmentStart == null || segmentEnd == null) return;
      if (!movementValid) return;
      const resumeQueue = pendingSaveQueue;
      const queue =
        resumeQueue ??
        (saveSourcePaths.length > 0 ? saveSourcePaths : currentPath ? [currentPath] : []);
      if (queue.length === 0) return;
      if (resumeQueue) setPendingSaveQueue(null);
      setSaving(true);
      setSaveStatus("Saving…");
      setSaveError(false);
      try {
        let lastCropped = "";
        for (let i = 0; i < queue.length; i++) {
          const body: Record<string, unknown> = {
            sourcePath: queue[i],
            startSample: segmentStart,
            endSample: segmentEnd,
            movementType: movementChoice,
            overwrite: i === 0 && (overwriteFirst || resumeQueue != null),
          };
          if (movementChoice === MOVEMENT_OTHER) {
            body.customLabel = customLabel.trim();
          }
          const res = await fetch(`${API}/segment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          const out = (await res.json()) as {
            error?: string;
            code?: string;
            minSamples?: number;
            exists?: boolean;
            path?: string;
            croppedPath?: string;
          };
          if (res.status === 409 && out.exists) {
            setConflictPath(out.path ?? "");
            setPendingSaveQueue(queue.slice(i));
            setOverwriteOpen(true);
            setSaveStatus("");
            return;
          }
          if (!res.ok) {
            if (out.code === "SEGMENT_TOO_SHORT" && typeof out.minSamples === "number") {
              throw new Error(
                `Segment too short for training (need ≥ ${out.minSamples} samples per crop).`
              );
            }
            throw new Error(out.error || res.statusText);
          }
          if (out.error) throw new Error(out.error);
          if (out.croppedPath) lastCropped = out.croppedPath;
        }
        setSaveStatus(
          queue.length > 1
            ? `Saved ${queue.length} files${lastCropped ? ` (last: ${lastCropped})` : ""}`
            : `Saved ${lastCropped}`
        );
        setSegmentStart(null);
        setSegmentEnd(null);
        setHoverSample(null);
        refreshSegments();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        setSaveStatus(`Save failed: ${msg}`);
        setSaveError(true);
      } finally {
        setSaving(false);
      }
    },
    [
      segmentStart,
      segmentEnd,
      currentPath,
      saveSourcePaths,
      pendingSaveQueue,
      movementChoice,
      customLabel,
      movementValid,
      refreshSegments,
    ]
  );

  useEffect(() => {
    runSaveRef.current = runSave;
  }, [runSave]);

  const saveSegment = () => {
    void runSave(false);
  };

  const deleteSegment = (id: string) => {
    fetch(`${API}/segment/${encodeURIComponent(id)}`, { method: "DELETE" }).then(() =>
      refreshSegments()
    );
  };

  const resetChartScaling = () => {
    setChartScaling(DEFAULT_CHART_SCALING);
    setSampleFromInput("");
    setSampleToInput("");
    setHorizontalZoomSlider(0);
  };

  const applySampleWindow = () => {
    const n = labelData?.samplesPerChannel ?? 0;
    if (n <= 0) return;
    const parseOrNull = (s: string): number | null => {
      const t = s.trim();
      if (t === "") return null;
      const v = parseInt(t, 10);
      if (Number.isNaN(v)) return null;
      return v;
    };
    const from = parseOrNull(sampleFromInput);
    const to = parseOrNull(sampleToInput);
    setChartScaling((prev) => ({
      ...prev,
      sampleWindowMin: from,
      sampleWindowMax: to,
    }));
    const { start, end } = resolveSampleWindow(n, from, to);
    const span = end - start + 1;
    setHorizontalZoomSlider(horizontalZoomSliderFromSpan(n, span));
  };

  const fullSampleRange = () => {
    setSampleFromInput("");
    setSampleToInput("");
    setHorizontalZoomSlider(0);
    setChartScaling((prev) => ({
      ...prev,
      sampleWindowMin: null,
      sampleWindowMax: null,
    }));
  };

  const hasChartData = Boolean(labelData && labelData.channels.length > 0);
  const nSamples = labelData?.samplesPerChannel ?? 0;

  return (
    <div
      className={
        hasChartData
          ? "flex h-full min-h-0 flex-1 flex-col gap-3 md:gap-4"
          : "flex flex-1 flex-col gap-4 md:gap-6"
      }
    >
      <AlertDialog
        open={overwriteOpen}
        onOpenChange={(open) => {
          setOverwriteOpen(open);
          if (!open) {
            setSaving(false);
            setPendingSaveQueue(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>File already exists</AlertDialogTitle>
            <AlertDialogDescription className="break-all font-mono text-xs">
              {conflictPath ? conflictPath : "A segment file with this name already exists."} Overwrite
              it?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setOverwriteOpen(false);
                void runSave(true);
              }}
            >
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Card className="shrink-0">
        <CardHeader>
          <CardTitle>Live demo</CardTitle>
          <CardDescription>
            PaPi trial folders under data/live_demo — prefers DA2; optional paired DA1+DA2 with shared timing
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="live-trial" className="text-xs text-muted-foreground">
                Trial
              </Label>
              <Select
                value={liveTrialId ? liveTrialId : NO_TRIAL}
                onValueChange={(v) => onLiveTrialSelect(v === NO_TRIAL ? "" : v)}
              >
                <SelectTrigger id="live-trial" className="w-[min(100%,22rem)]">
                  <SelectValue placeholder="—" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_TRIAL}>— None —</SelectItem>
                  {liveDemoCatalog.map((t) => (
                    <SelectItem key={t.trialId} value={t.trialId}>
                      <span
                        className={completionStatusTextClass(
                          trialStatusByTrialId.get(t.trialId) ?? "neutral"
                        )}
                      >
                        {t.trialId}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {selectedLiveTrial && !pairDa ? (
              <div className="grid gap-1.5">
                <Label htmlFor="live-emg" className="text-xs text-muted-foreground">
                  EMG file
                </Label>
                <Select value={liveEmgPath} onValueChange={onLiveEmgSelect}>
                  <SelectTrigger id="live-emg" className="w-[min(100%,28rem)]">
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedLiveTrial.emgFiles.map((f) => (
                      <SelectItem key={f.relPath} value={f.relPath}>
                        <span
                          className={completionStatusTextClass(
                            fileCoverageBySourcePath.get(f.relPath)?.status ?? "neutral"
                          )}
                        >
                          {f.displayName}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {selectedLiveTrial?.canPairDA ? (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="rounded border-input"
                  checked={pairDa}
                  onChange={onPairDaChange}
                />
                Pair DA1 + DA2 (two exports)
              </label>
            ) : null}
            {showAuxOverlayToggle ? (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="rounded border-input"
                  checked={useAuxOverlays}
                  onChange={onUseAuxOverlaysChange}
                />
                Use AUX overlays
              </label>
            ) : null}
          </div>
          <div className="grid gap-2 rounded-md border border-border/60 bg-muted/20 p-3 md:grid-cols-3">
            <div className="grid gap-1">
              <Label htmlFor="derived-pre-wait" className="text-xs text-muted-foreground">
                Derived pre-wait (s)
              </Label>
              <Input
                id="derived-pre-wait"
                type="number"
                min={0}
                step={0.1}
                value={derivedPreWaitSec}
                onChange={(e) => {
                  const n = parseFloat(e.target.value);
                  if (!Number.isFinite(n)) return;
                  setDerivedPreWaitSec(Math.max(0, n));
                }}
                className="h-8"
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="derived-post-wait" className="text-xs text-muted-foreground">
                Derived post-wait (s)
              </Label>
              <Input
                id="derived-post-wait"
                type="number"
                min={0}
                step={0.1}
                value={derivedPostWaitSec}
                onChange={(e) => {
                  const n = parseFloat(e.target.value);
                  if (!Number.isFinite(n)) return;
                  setDerivedPostWaitSec(Math.max(0, n));
                }}
                className="h-8"
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="derived-anchor-shift" className="text-xs text-muted-foreground">
                Derived anchor shift (s)
              </Label>
              <Input
                id="derived-anchor-shift"
                type="number"
                step={0.1}
                value={derivedAnchorShiftSec}
                onChange={(e) => {
                  const n = parseFloat(e.target.value);
                  if (!Number.isFinite(n)) return;
                  setDerivedAnchorShiftSec(n);
                }}
                className="h-8"
              />
            </div>
            <div className="md:col-span-3 flex items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground">
                Session only. These controls affect derived markers only; manual CSV markers are unchanged.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7"
                onClick={() => {
                  setDerivedPreWaitSec(DEFAULT_DERIVED_PRE_WAIT_SEC);
                  setDerivedPostWaitSec(DEFAULT_DERIVED_POST_WAIT_SEC);
                  setDerivedAnchorShiftSec(DEFAULT_DERIVED_ANCHOR_SHIFT_SEC);
                }}
              >
                Reset timing
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="shrink-0">
        <CardHeader>
          <CardTitle>Raw / cache</CardTitle>
          <CardDescription>
            CSV or NPY in data/raw/, NPY in live_demo/_cache_emg, or EMG *.sig under live_demo/PaPi* (same list as catalog)
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid w-full max-w-md gap-1.5">
                <Label htmlFor="file-filter" className="text-xs text-muted-foreground">
                  Filter files
                </Label>
                <Input
                  id="file-filter"
                  value={fileFilter}
                  onChange={(e) => setFileFilter(e.target.value)}
                  placeholder="Search by name or path…"
                  className="h-9"
                />
              </div>
              {fileStatus ? (
                <p className={`text-sm ${fileError ? "text-destructive" : "text-muted-foreground"}`}>
                  {fileStatus}
                </p>
              ) : null}
            </div>
            <div>
              <Label className="text-xs text-muted-foreground">Choose file</Label>
              <div className="mt-1 max-h-52 overflow-y-auto rounded-md border border-border">
                <button
                  type="button"
                  className={`flex w-full items-center px-3 py-2 text-left text-sm hover:bg-muted/80 ${
                    !selectedPath ? "bg-muted/50 font-medium" : ""
                  }`}
                  onClick={() => onSelectFile(NO_FILE)}
                >
                  — Load a file —
                </button>
                {filteredRawFiles.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-muted-foreground">No files match filter.</p>
                ) : (
                  filteredRawFiles.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      className={`flex w-full items-center px-3 py-2 text-left text-sm hover:bg-muted/80 ${
                        selectedPath === f.path ? "bg-muted/50 font-medium" : ""
                      }`}
                      onClick={() => onSelectFile(f.path)}
                    >
                      <span className="truncate font-mono text-xs">{f.name}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {trialOverlay ? (
        <Alert className="shrink-0">
          <AlertTitle>Live_demo_time_stamps — suggested order</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>Typical movement order for this trial (six movements). Use Other for anything else.</p>
            <ol className="list-decimal pl-5">
              {trialOverlay.labels.map((l) => {
                const done = segments.some(
                  (s) =>
                    trialIdFromSourcePath(s.sourcePath) === trialOverlay.trialId && s.label === l
                );
                return (
                  <li key={l} className="marker:font-normal">
                    <span className="mr-2 inline-block w-4 text-muted-foreground">{done ? "✓" : ""}</span>
                    {l}
                  </li>
                );
              })}
            </ol>
            <p>
              <Button variant="link" className="h-auto p-0" asChild>
                <a href={`${API}/timestamps-pdf`} target="_blank" rel="noopener noreferrer">
                  Open Live_demo_time_stamps.pdf
                </a>
              </Button>
            </p>
          </AlertDescription>
        </Alert>
      ) : null}

      {hasChartData && labelData?.liveDemoWarning ? (
        <Alert className="shrink-0 border-amber-500/40 bg-amber-500/[0.06]">
          <AlertTitle>Recording note</AlertTitle>
          <AlertDescription>{labelData.liveDemoWarning}</AlertDescription>
        </Alert>
      ) : null}

      {hasChartData && labelData ? (
        <Card
          ref={channelsPanelRef}
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card min-h-[min(88dvh,1200px)]"
        >
          <CardHeader className="shrink-0 space-y-3 pb-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base">Channels</CardTitle>
                <CardDescription>
                  {currentTotalSamples} total samples{currentPath ? ` · ${currentPath}` : ""}
                  {chartScaling.logScaleMode !== "none" ? (
                    <span className="mt-1 block text-xs">{logScaleLabel(chartScaling.logScaleMode)}</span>
                  ) : null}
                  {auxChartCaption ? (
                    <span className="mt-2 block text-xs text-amber-900/90 dark:text-amber-100/90">
                      {auxChartCaption}
                    </span>
                  ) : null}
                </CardDescription>
              </div>
            </div>

            <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="log-scale" className="text-xs text-muted-foreground">
                  Amplitude scale
                </Label>
                <Select
                  value={chartScaling.logScaleMode}
                  onValueChange={(v) =>
                    setChartScaling((p) => ({ ...p, logScaleMode: v as LogScaleMode }))
                  }
                >
                  <SelectTrigger id="log-scale" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LOG_SCALE_MODES.map((m) => (
                      <SelectItem key={m} value={m} className="text-xs">
                        {m === "none"
                          ? "Linear (no log)"
                          : m === "ln"
                            ? "Natural log (ln)"
                            : m === "log10"
                              ? "Base 10 (log₁₀)"
                              : m === "log2"
                                ? "Base 2 (log₂)"
                                : m === "log5"
                                  ? "Base 5 (log₅)"
                                  : m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="y-range-mode" className="text-xs text-muted-foreground">
                  Y range
                </Label>
                <Select
                  value={chartScaling.yRangeMode}
                  onValueChange={(v) =>
                    setChartScaling((p) => ({ ...p, yRangeMode: v as YRangeMode }))
                  }
                >
                  <SelectTrigger id="y-range-mode" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Y_RANGE_MODES.map((m) => (
                      <SelectItem key={m} value={m} className="text-xs">
                        {yRangeModeLabel(m)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="padding-pct" className="text-xs text-muted-foreground">
                  Range padding (%)
                </Label>
                <Select
                  value={String(chartScaling.rangePaddingPct)}
                  onValueChange={(v) =>
                    setChartScaling((p) => ({ ...p, rangePaddingPct: parseFloat(v) }))
                  }
                >
                  <SelectTrigger id="padding-pct" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PADDING_PRESETS.map((p) => (
                      <SelectItem key={p} value={String(p)} className="text-xs">
                        {p}%
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="vertical-zoom" className="text-xs text-muted-foreground">
                  Vertical zoom
                </Label>
                <span className="text-xs font-medium tabular-nums text-foreground">
                  {formatVerticalZoomLabel(chartScaling.verticalZoom)}
                </span>
              </div>
              <input
                id="vertical-zoom"
                type="range"
                min={0}
                max={1000}
                step={1}
                value={verticalZoomToSlider1000(chartScaling.verticalZoom)}
                onChange={(e) =>
                  setChartScaling((p) => ({
                    ...p,
                    verticalZoom: slider1000ToVerticalZoom(Number(e.target.value)),
                  }))
                }
                className="h-2 w-full cursor-pointer accent-primary"
                aria-valuemin={0}
                aria-valuemax={1000}
                aria-valuenow={verticalZoomToSlider1000(chartScaling.verticalZoom)}
                aria-valuetext={formatVerticalZoomLabel(chartScaling.verticalZoom)}
              />
              <div
                className="relative h-4 text-[10px] leading-none text-muted-foreground"
                aria-hidden
              >
                {VERTICAL_ZOOM_SLIDER_TICKS.map(({ zoom, label }) => {
                  const pct = verticalZoomToSliderPercent(zoom);
                  const isEdge = zoom <= 0.1005 || zoom >= 9.995;
                  return (
                    <span
                      key={label}
                      className={`absolute top-0 ${isEdge ? "" : "-translate-x-1/2"}`}
                      style={isEdge ? (zoom <= 0.11 ? { left: 0 } : { right: 0 }) : { left: `${pct}%` }}
                    >
                      {label}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="horizontal-zoom" className="text-xs text-muted-foreground">
                  Horizontal zoom
                </Label>
                <span className="text-xs font-medium tabular-nums text-foreground">
                  {horizontalZoomSlider <= 0 ? "Full" : `${horizontalZoomSlider / 10}%`}
                </span>
              </div>
              <input
                id="horizontal-zoom"
                type="range"
                min={0}
                max={1000}
                step={1}
                value={horizontalZoomSlider}
                onChange={(e) =>
                  onHorizontalZoomSliderChange(Number(e.target.value))
                }
                className="h-2 w-full cursor-pointer accent-primary"
                aria-valuemin={0}
                aria-valuemax={1000}
                aria-valuenow={horizontalZoomSlider}
                aria-valuetext={horizontalZoomSlider <= 0 ? "Full range" : "Zoomed in"}
              />
              <p className="text-[10px] leading-snug text-muted-foreground">
                Drag, swipe, or horizontal scroll (Shift+scroll) on the chart to pan along time when zoomed in.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
              <div className="flex flex-wrap gap-2">
                <div className="grid gap-1">
                  <Label className="text-xs text-muted-foreground">Sample from</Label>
                  <Input
                    className="h-8 w-24 text-xs"
                    inputMode="numeric"
                    placeholder={`0 … ${Math.max(0, nSamples - 1)}`}
                    value={sampleFromInput}
                    onChange={(e) => setSampleFromInput(e.target.value)}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs text-muted-foreground">Sample to</Label>
                  <Input
                    className="h-8 w-24 text-xs"
                    inputMode="numeric"
                    placeholder={`0 … ${Math.max(0, nSamples - 1)}`}
                    value={sampleToInput}
                    onChange={(e) => setSampleToInput(e.target.value)}
                  />
                </div>
                <Button type="button" variant="secondary" size="sm" className="h-8" onClick={applySampleWindow}>
                  Apply window
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-8" onClick={fullSampleRange}>
                  Full range
                </Button>
                <Button type="button" variant="secondary" size="sm" className="h-8" onClick={toggleChannelsFullscreen}>
                  {chartFullscreen ? "Exit full screen" : "Full screen"}
                </Button>
              </div>
              <Button type="button" variant="ghost" size="sm" className="h-8" onClick={resetChartScaling}>
                Reset chart options
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col pt-0">
            <div className="flex min-h-0 flex-1 flex-col">
            <StackedChannelCharts
              channels={labelData.channels}
              samplesPerChannel={labelData.samplesPerChannel}
              onSampleClick={onSampleClick}
              onSampleHover={onSampleHover}
              hoverForSelection={selectingEnd}
              segmentHighlight={segmentHighlight}
              savedSegmentRanges={savedSegmentRangesForChart}
              chartScaling={chartScaling}
              timeAxisMode={labelData.timeBase === "seconds" ? "seconds" : "samples"}
              sampleRateHz={labelData.sampleRateHz}
              onHorizontalPanDelta={onHorizontalPanDelta}
              liveDemoOverlays={
                liveDemoStackOverlayActive
                  ? {
                      enabled: true,
                      sampleRateHz: labelData.sampleRateHz!,
                      pulseSec: useAuxOverlays ? labelData.auxPulse ?? null : null,
                      nominalWindows: (labelData.nominalWindows ?? []).map((w) => ({
                        label: w.label,
                        startSec: w.startSec,
                        endSec: w.endSec,
                      })),
                      startMarkers: (labelData.movementStartMarkers ?? []).map((m) => ({
                        label: m.label,
                        startSec: m.startSec,
                        source: m.source,
                      })),
                    }
                  : {
                      enabled: false,
                      sampleRateHz: 1,
                      pulseSec: null,
                      nominalWindows: [],
                      startMarkers: [],
                    }
              }
              dualSplitIndex={labelData.dualSplitIndex}
              dualGroupLabels={labelData.dualGroupLabels}
            />
            </div>
          </CardContent>
        </Card>
      ) : null}

      {hasChartData ? (
        <Card className="shrink-0">
          <CardHeader>
            <CardTitle className="text-base">Segment</CardTitle>
            <CardDescription>{segmentRangeText}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {segmentShorterThanTraining ? (
              <Alert className="border-amber-500/40 bg-amber-500/[0.06]">
                <AlertTitle className="text-sm">Short segment</AlertTitle>
                <AlertDescription className="text-xs">
                  Training uses windows of {minSegmentSamples} samples; this selection has length{" "}
                  {segmentSpanSamples} (exported rows = end − start). Crops shorter than the minimum
                  produce no training windows unless you change AXONNIC_LABEL_MIN_SEGMENT_SAMPLES.
                </AlertDescription>
              </Alert>
            ) : null}
            {segmentStart !== null && segmentEnd !== null && nSamples > 0 ? (
              <div className="space-y-3 border-b border-border pb-4">
                <p className="text-xs font-medium text-muted-foreground">Adjust segment (samples)</p>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="segment-start-slider" className="text-xs text-muted-foreground">
                      Start
                    </Label>
                    <span className="text-xs font-medium tabular-nums">
                      {segmentStart}
                      {labelData?.timeBase === "seconds" &&
                      labelData.sampleRateHz &&
                      labelData.sampleRateHz > 0
                        ? ` (${(segmentStart / labelData.sampleRateHz).toFixed(3)} s)`
                        : ""}
                    </span>
                  </div>
                  <input
                    id="segment-start-slider"
                    type="range"
                    min={0}
                    max={Math.max(0, nSamples - 1)}
                    step={1}
                    value={segmentStart}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      pendingSegmentSliderRef.current = {
                        ...pendingSegmentSliderRef.current,
                        start: v,
                      };
                      scheduleSegmentSliderFlush();
                    }}
                    className="h-2 w-full cursor-pointer accent-primary"
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="segment-end-slider" className="text-xs text-muted-foreground">
                      End
                    </Label>
                    <span className="text-xs font-medium tabular-nums">
                      {segmentEnd}
                      {labelData?.timeBase === "seconds" &&
                      labelData.sampleRateHz &&
                      labelData.sampleRateHz > 0
                        ? ` (${(segmentEnd / labelData.sampleRateHz).toFixed(3)} s)`
                        : ""}
                    </span>
                  </div>
                  <input
                    id="segment-end-slider"
                    type="range"
                    min={0}
                    max={Math.max(0, nSamples - 1)}
                    step={1}
                    value={segmentEnd}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      pendingSegmentSliderRef.current = {
                        ...pendingSegmentSliderRef.current,
                        end: v,
                      };
                      scheduleSegmentSliderFlush();
                    }}
                    className="h-2 w-full cursor-pointer accent-primary"
                  />
                </div>
              </div>
            ) : null}
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid w-full max-w-md gap-2">
                <Label htmlFor="movement-type">Movement</Label>
                <Select value={movementChoice} onValueChange={setMovementChoice}>
                  <SelectTrigger id="movement-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[...canonicalLabels, MOVEMENT_OTHER].map((m) => (
                      <SelectItem key={m} value={m}>
                        {m === MOVEMENT_OTHER ? "Other (custom label)" : m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {movementChoice === MOVEMENT_OTHER ? (
                  <div className="grid gap-1.5">
                    <Label htmlFor="custom-label" className="text-muted-foreground">
                      Custom label
                    </Label>
                    <Input
                      id="custom-label"
                      value={customLabel}
                      onChange={(e) => setCustomLabel(e.target.value)}
                      placeholder="Describe this segment"
                    />
                  </div>
                ) : null}
              </div>
              <Button onClick={saveSegment} disabled={!canSave}>
                Save segment
              </Button>
            </div>
            {saveStatus ? (
              <p className={`text-sm ${saveError ? "text-destructive" : "text-muted-foreground"}`}>
                {saveStatus}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div
        className={`shrink-0 ${hasChartData ? "max-h-[40vh] overflow-y-auto md:max-h-none md:overflow-visible" : ""}`}
      >
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">Saved segments</h2>
          <div className="grid gap-1.5">
            <Label htmlFor="gallery-trial">Trial</Label>
            <Select
              value={galleryTrialScope}
              onValueChange={(v) => setGalleryTrialScope(v as "all" | string)}
            >
              <SelectTrigger id="gallery-trial" className="w-[min(100%,280px)]">
                <SelectValue placeholder="Trial" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All trials</SelectItem>
                {liveDemoCatalog.map((t) => (
                  <SelectItem key={t.trialId} value={t.trialId}>
                    {t.trialId}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <Separator className="mb-4" />
        {segments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No saved segments yet.</p>
        ) : filteredGallerySegments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No segments match the current filters.</p>
        ) : (
          <ul className="space-y-2">
            {filteredGallerySegments.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-sm"
              >
                <span>
                  {s.sourcePath} [{s.startSample}–{s.endSample}] → {s.label}
                </span>
                <Button variant="outline" size="sm" type="button" onClick={() => deleteSegment(s.id)}>
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-8 space-y-4">
          <div>
            <h3 className="mb-1 text-base font-semibold">Segment previews</h3>
            <p className="text-xs text-muted-foreground">
              Cropped waveforms for the rows listed above under Saved segments. The Trial control filters that list. For
              a selected trial, both DA1 and DA2 segments appear when both EMG files exist in the catalog. If the trial
              only has one EMG, the chart’s selected EMG path narrows the list. “All trials” shows every saved segment.
            </p>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 [&>*]:min-w-0">
            {filteredGallerySegments.map((s) =>
              s.croppedPath ? (
                <SegmentCropPreview
                  key={s.id}
                  croppedPath={s.croppedPath!}
                  title={s.label}
                  sourcePath={s.sourcePath}
                  sampleStart={s.startSample}
                  sampleEnd={s.endSample}
                />
              ) : null
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
