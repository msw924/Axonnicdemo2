import { Activity, Brain, Gauge, Pause, Play, Signal } from "lucide-react";
import { api } from "@/lib/api";
import { useEffect, useMemo, useState } from "react";
import { useStatusPolling } from "@/hooks/useStatusPolling";
import { StatCard } from "@/components/StatCard";
import { PageHeader } from "@/components/PageHeader";
import { StackedChannelCharts } from "@/components/StackedChannelCharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_CHART_SCALING,
  Y_RANGE_MODES,
  VERTICAL_ZOOM_SLIDER_TICKS,
  formatVerticalZoomLabel,
  slider1000ToVerticalZoom,
  verticalZoomToSlider1000,
  verticalZoomToSliderPercent,
  type YRangeMode,
} from "@/lib/chartScaling";
import { LOG_SCALE_MODES, type LogScaleMode } from "@/lib/signalTransform";

type LivePreviewPayload = {
  requestedHistorySec?: number;
  sampleRateHz?: number;
  displaySampleRateHz?: number;
  channelCount?: number;
  targetSamplesPerChannel?: number;
  windowFillRatio?: number;
  windowReady?: boolean;
  samplesPerChannel?: number;
  rawSamplesPerChannel?: number;
  historySec?: number;
  binMsRequested?: number;
  binMsEffective?: number;
  aggregation?: "raw" | "rms" | "mav" | "peak";
  displaySmoothBins?: number;
  activation?: number[];
  stats?: { meanVolts: number; rmsVolts: number; peakVolts: number };
  predictionSegments?: { label: string; confidence: number; startSec: number; endSec: number }[];
  channels?: number[][];
  auxChannel?: number[];
};

type DisplayAggregation = "raw" | "rms" | "mav" | "peak";

type MonitorDisplaySettings = {
  historySec: number;
  binMs: number;
  aggregation: DisplayAggregation;
  displaySmoothBins: number;
  maxPoints: number;
  logScaleMode: LogScaleMode;
  yRangeMode: YRangeMode;
  rangePaddingPct: number;
  verticalZoom: number;
};

const DISPLAY_SETTINGS_KEY = "axonnic-monitor-display-settings-v3";
const HISTORY_PRESETS_SEC = [30, 60, 120, 180, 300] as const;
const PADDING_PRESETS = [0, 1, 2, 5, 10, 15] as const;
const NO_SEGMENT_HIGHLIGHT = { start: null, end: null } as const;

function yRangeModeLabel(m: YRangeMode): string {
  switch (m) {
    case "globalSymmetric":
      return "Global symmetric (+/- peak)";
    case "globalMinMax":
      return "Global min/max";
    case "globalPeakToPeak":
      return "Global peak-to-peak";
    case "perChannelAuto":
      return "Per-channel auto";
    default:
      return m;
  }
}

function loadDisplaySettings(): MonitorDisplaySettings {
  if (typeof window === "undefined") {
    return {
      historySec: 120,
      binMs: 10,
      aggregation: "raw",
      displaySmoothBins: 0,
      maxPoints: 6000,
      logScaleMode: "none",
      yRangeMode: DEFAULT_CHART_SCALING.yRangeMode,
      rangePaddingPct: DEFAULT_CHART_SCALING.rangePaddingPct,
      verticalZoom: DEFAULT_CHART_SCALING.verticalZoom,
    };
  }
  try {
    const raw = window.localStorage.getItem(DISPLAY_SETTINGS_KEY);
    if (!raw) {
      return {
        historySec: 120,
        binMs: 10,
        aggregation: "raw",
        displaySmoothBins: 0,
        maxPoints: 6000,
        logScaleMode: "none",
        yRangeMode: DEFAULT_CHART_SCALING.yRangeMode,
        rangePaddingPct: DEFAULT_CHART_SCALING.rangePaddingPct,
        verticalZoom: DEFAULT_CHART_SCALING.verticalZoom,
      };
    }
    const parsed = JSON.parse(raw) as Partial<MonitorDisplaySettings>;
    return {
      historySec: Number.isFinite(parsed.historySec) ? Math.max(1, Math.round(parsed.historySec!)) : 120,
      binMs: Number.isFinite(parsed.binMs) ? Math.max(1, Math.round(parsed.binMs!)) : 10,
      aggregation:
        parsed.aggregation === "raw" ||
        parsed.aggregation === "mav" ||
        parsed.aggregation === "peak" ||
        parsed.aggregation === "rms"
          ? parsed.aggregation
          : "raw",
      displaySmoothBins: Number.isFinite(parsed.displaySmoothBins)
        ? Math.max(0, Math.round(parsed.displaySmoothBins!))
        : 0,
      maxPoints: Number.isFinite(parsed.maxPoints) ? Math.max(200, Math.round(parsed.maxPoints!)) : 6000,
      logScaleMode:
        parsed.logScaleMode && LOG_SCALE_MODES.includes(parsed.logScaleMode)
          ? parsed.logScaleMode
          : "none",
      yRangeMode:
        parsed.yRangeMode && Y_RANGE_MODES.includes(parsed.yRangeMode)
          ? parsed.yRangeMode
          : DEFAULT_CHART_SCALING.yRangeMode,
      rangePaddingPct: Number.isFinite(parsed.rangePaddingPct)
        ? Math.max(0, Math.min(20, Math.round(parsed.rangePaddingPct!)))
        : DEFAULT_CHART_SCALING.rangePaddingPct,
      verticalZoom: Number.isFinite(parsed.verticalZoom)
        ? Math.max(0.1, Math.min(10, Number(parsed.verticalZoom)))
        : DEFAULT_CHART_SCALING.verticalZoom,
    };
  } catch {
    return {
      historySec: 120,
      binMs: 10,
      aggregation: "raw",
      displaySmoothBins: 0,
      maxPoints: 6000,
      logScaleMode: "none",
      yRangeMode: DEFAULT_CHART_SCALING.yRangeMode,
      rangePaddingPct: DEFAULT_CHART_SCALING.rangePaddingPct,
      verticalZoom: DEFAULT_CHART_SCALING.verticalZoom,
    };
  }
}

function formatMicroVolts(volts: number | undefined): string {
  if (!Number.isFinite(volts)) return "---";
  return `${(Number(volts) * 1e6).toFixed(2)} µV`;
}

function predictionColor(label: string): string {
  const palette = [
    "bg-blue-500/70",
    "bg-emerald-500/70",
    "bg-violet-500/70",
    "bg-amber-500/70",
    "bg-cyan-500/70",
    "bg-pink-500/70",
    "bg-rose-500/70",
  ];
  let hash = 0;
  for (let i = 0; i < label.length; i++) hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  return palette[hash % palette.length]!;
}

export function MonitorPage() {
  const { movement, confidence, status, isConnected } = useStatusPolling(300);
  const [activeModel, setActiveModel] = useState("---");
  const [livePreview, setLivePreview] = useState<LivePreviewPayload | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [displaySettings, setDisplaySettings] = useState<MonitorDisplaySettings>(() => loadDisplaySettings());

  useEffect(() => {
    fetch(api("/api/models/active"))
      .then((r) => r.json())
      .then((d) => setActiveModel(d?.active?.name ?? d?.active?.artifact_dir ?? "Default"))
      .catch(() => setActiveModel("---"));
  }, []);

  useEffect(() => {
    window.localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(displaySettings));
  }, [displaySettings]);

  useEffect(() => {
    if (paused) return;
    let cancelled = false;
    const poll = () => {
      const params = new URLSearchParams({
        historySec: String(displaySettings.historySec),
        binMs: String(displaySettings.binMs),
        aggregation: displaySettings.aggregation,
        displaySmoothBins: String(displaySettings.displaySmoothBins),
        maxPoints: String(displaySettings.maxPoints),
      });
      fetch(api(`/api/live/preview?${params.toString()}`))
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json() as Promise<LivePreviewPayload>;
        })
        .then((d) => {
          if (!cancelled) {
            setLivePreview(d);
            setPreviewError(null);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLivePreview(null);
            setPreviewError("No preview (is the app-ts server running?)");
          }
        });
    };
    poll();
    const id = window.setInterval(poll, 250);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [displaySettings, paused]);

  const signalQuality = isConnected ? "Good" : status.includes("Listening") ? "Waiting" : "No Signal";
  const signalVariant = isConnected ? ("success" as const) : status.includes("Listening") ? ("warning" as const) : ("destructive" as const);

  const spc = livePreview?.samplesPerChannel ?? 0;
  const hasWaveform =
    Array.isArray(livePreview?.channels) &&
    livePreview!.channels!.length > 0 &&
    spc > 0;
  const activation = livePreview?.activation ?? [];
  const windowFillPct = Math.round(Math.max(0, Math.min(100, (livePreview?.windowFillRatio ?? 0) * 100)));
  const targetSamples = livePreview?.targetSamplesPerChannel ?? spc;
  const chartSamplesPerChannel = Math.max(spc, targetSamples);

  const chartScaling = useMemo(
    () => ({
      ...DEFAULT_CHART_SCALING,
      logScaleMode: displaySettings.logScaleMode,
      yRangeMode: displaySettings.yRangeMode,
      rangePaddingPct: displaySettings.rangePaddingPct,
      verticalZoom: displaySettings.verticalZoom,
      sampleWindowMin: 0,
      sampleWindowMax: chartSamplesPerChannel > 0 ? chartSamplesPerChannel - 1 : 0,
    }),
    [
      displaySettings.logScaleMode,
      displaySettings.yRangeMode,
      displaySettings.rangePaddingPct,
      displaySettings.verticalZoom,
      chartSamplesPerChannel,
    ]
  );

  const predictionSegments = useMemo(() => {
    const segments = livePreview?.predictionSegments ?? [];
    const duration = livePreview?.historySec ?? 0;
    if (duration <= 0) return [];
    return segments.filter((s) => s.endSec > s.startSec);
  }, [livePreview?.predictionSegments, livePreview?.historySec]);

  return (
    <div className="flex flex-1 flex-col gap-4 min-h-0">
      <PageHeader
        title="Live Monitor"
        description="Real-time EMG (volts RTI, MATLAB/bp ADC path) and movement classification"
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 shrink-0">
        <StatCard
          icon={Activity}
          label="Movement"
          value={movement}
          variant={movement !== "---" && movement !== "?" ? "success" : "default"}
        />
        <StatCard
          icon={Gauge}
          label="Confidence"
          value={confidence > 0 ? `${(confidence * 100).toFixed(1)}%` : "---"}
          variant={confidence >= 0.8 ? "success" : confidence >= 0.5 ? "warning" : "default"}
        />
        <StatCard icon={Signal} label="Signal" value={signalQuality} variant={signalVariant} />
        <StatCard icon={Brain} label="Model" value={activeModel} />
      </div>

      <div className="rounded-lg border border-border bg-card p-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-history-sec" className="text-xs text-muted-foreground">
              Window preset
            </Label>
            <Select
              value={String(displaySettings.historySec)}
              onValueChange={(value) =>
                setDisplaySettings((prev) => ({ ...prev, historySec: Math.max(1, parseInt(value, 10) || 120) }))
              }
            >
              <SelectTrigger id="monitor-history-sec" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HISTORY_PRESETS_SEC.map((sec) => (
                  <SelectItem key={sec} value={String(sec)} className="text-xs">
                    {sec}s
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-history-custom" className="text-xs text-muted-foreground">
              Window (seconds)
            </Label>
            <Input
              id="monitor-history-custom"
              className="h-8 text-xs"
              inputMode="numeric"
              value={String(displaySettings.historySec)}
              onChange={(e) =>
                setDisplaySettings((prev) => ({
                  ...prev,
                  historySec: Math.max(1, Math.min(1800, parseInt(e.target.value || "120", 10) || 120)),
                }))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-bin-ms" className="text-xs text-muted-foreground">
              Bin width (ms)
            </Label>
            <Input
              id="monitor-bin-ms"
              className="h-8 text-xs"
              inputMode="numeric"
              value={String(displaySettings.binMs)}
              onChange={(e) =>
                setDisplaySettings((prev) => ({
                  ...prev,
                  binMs: Math.max(1, Math.min(1000, parseInt(e.target.value || "10", 10) || 10)),
                }))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-aggregation" className="text-xs text-muted-foreground">
              Aggregation
            </Label>
            <Select
              value={displaySettings.aggregation}
              onValueChange={(value) =>
                setDisplaySettings((prev) => ({ ...prev, aggregation: value as DisplayAggregation }))
              }
            >
              <SelectTrigger id="monitor-aggregation" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="raw" className="text-xs">Raw (signed)</SelectItem>
                <SelectItem value="rms" className="text-xs">RMS</SelectItem>
                <SelectItem value="mav" className="text-xs">Mean absolute</SelectItem>
                <SelectItem value="peak" className="text-xs">Peak abs</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-smooth-bins" className="text-xs text-muted-foreground">
              Extra smooth (bins)
            </Label>
            <Input
              id="monitor-smooth-bins"
              className="h-8 text-xs"
              inputMode="numeric"
              value={String(displaySettings.displaySmoothBins)}
              onChange={(e) =>
                setDisplaySettings((prev) => ({
                  ...prev,
                  displaySmoothBins: Math.max(0, Math.min(100, parseInt(e.target.value || "0", 10) || 0)),
                }))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-max-points" className="text-xs text-muted-foreground">
              Max points/channel
            </Label>
            <Input
              id="monitor-max-points"
              className="h-8 text-xs"
              inputMode="numeric"
              value={String(displaySettings.maxPoints)}
              onChange={(e) =>
                setDisplaySettings((prev) => ({
                  ...prev,
                  maxPoints: Math.max(200, Math.min(50000, parseInt(e.target.value || "6000", 10) || 6000)),
                }))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-log-scale" className="text-xs text-muted-foreground">
              Amplitude scale
            </Label>
            <Select
              value={displaySettings.logScaleMode}
              onValueChange={(value) =>
                setDisplaySettings((prev) => ({ ...prev, logScaleMode: value as LogScaleMode }))
              }
            >
              <SelectTrigger id="monitor-log-scale" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOG_SCALE_MODES.map((mode) => (
                  <SelectItem key={mode} value={mode} className="text-xs">
                    {mode === "none"
                      ? "Linear (no log)"
                      : mode === "ln"
                        ? "Natural log (ln)"
                        : mode === "log10"
                          ? "Base 10 (log10)"
                          : mode === "log2"
                            ? "Base 2 (log2)"
                            : "Base 5 (log5)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-y-range-mode" className="text-xs text-muted-foreground">
              Y range
            </Label>
            <Select
              value={displaySettings.yRangeMode}
              onValueChange={(value) =>
                setDisplaySettings((prev) => ({ ...prev, yRangeMode: value as YRangeMode }))
              }
            >
              <SelectTrigger id="monitor-y-range-mode" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Y_RANGE_MODES.map((mode) => (
                  <SelectItem key={mode} value={mode} className="text-xs">
                    {yRangeModeLabel(mode)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="monitor-padding-pct" className="text-xs text-muted-foreground">
              Range padding (%)
            </Label>
            <Select
              value={String(displaySettings.rangePaddingPct)}
              onValueChange={(value) =>
                setDisplaySettings((prev) => ({ ...prev, rangePaddingPct: Math.max(0, parseFloat(value) || 0) }))
              }
            >
              <SelectTrigger id="monitor-padding-pct" className="h-8 text-xs">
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
          <div className="flex items-end gap-2">
            <Button
              type="button"
              variant={paused ? "default" : "secondary"}
              size="sm"
              className="h-8"
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? <Play className="mr-1 h-3.5 w-3.5" /> : <Pause className="mr-1 h-3.5 w-3.5" />}
              {paused ? "Resume" : "Pause"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() =>
                setDisplaySettings((prev) => ({
                  ...prev,
                  logScaleMode: "none",
                  yRangeMode: DEFAULT_CHART_SCALING.yRangeMode,
                  rangePaddingPct: DEFAULT_CHART_SCALING.rangePaddingPct,
                  verticalZoom: DEFAULT_CHART_SCALING.verticalZoom,
                }))
              }
            >
              Reset chart
            </Button>
          </div>
        </div>
        <div className="mt-3 space-y-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="monitor-vertical-zoom" className="text-xs text-muted-foreground">
              Vertical zoom
            </Label>
            <span className="text-xs font-medium tabular-nums text-foreground">
              {formatVerticalZoomLabel(displaySettings.verticalZoom)}
            </span>
          </div>
          <input
            id="monitor-vertical-zoom"
            type="range"
            min={0}
            max={1000}
            step={1}
            value={verticalZoomToSlider1000(displaySettings.verticalZoom)}
            onChange={(e) =>
              setDisplaySettings((prev) => ({
                ...prev,
                verticalZoom: slider1000ToVerticalZoom(Number(e.target.value)),
              }))
            }
            className="h-2 w-full cursor-pointer accent-primary"
            aria-valuemin={0}
            aria-valuemax={1000}
            aria-valuenow={verticalZoomToSlider1000(displaySettings.verticalZoom)}
            aria-valuetext={formatVerticalZoomLabel(displaySettings.verticalZoom)}
          />
          <div className="relative h-4 text-[10px] leading-none text-muted-foreground" aria-hidden>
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
      </div>

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card min-h-[min(88dvh,1200px)]">
        {previewError ? (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
            {previewError}
          </div>
        ) : hasWaveform ? (
          <>
            <CardHeader className="shrink-0 space-y-1 pb-2">
              <CardTitle className="text-base">Live Monitor</CardTitle>
              <CardDescription className="text-xs">
                {livePreview!.channelCount} ch @ {livePreview!.sampleRateHz} Hz source · {spc}/{targetSamples} display points @{" "}
                {livePreview!.displaySampleRateHz?.toFixed(2)} Hz · {livePreview!.requestedHistorySec?.toFixed(1)} s target window ·{" "}
                {(livePreview!.aggregation === "raw" ? "Raw signed" : livePreview!.aggregation?.toUpperCase())} bins ({livePreview!.binMsEffective?.toFixed(2)} ms effective) ·
                amplitude in V (×10⁶ for µV)
              </CardDescription>
              <div className="grid shrink-0 grid-cols-1 gap-1 pt-1 text-[11px] text-muted-foreground md:grid-cols-3">
                <div>Mean: {formatMicroVolts(livePreview?.stats?.meanVolts)}</div>
                <div>RMS: {formatMicroVolts(livePreview?.stats?.rmsVolts)}</div>
                <div>Peak |V|: {formatMicroVolts(livePreview?.stats?.peakVolts)}</div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {livePreview?.windowReady
                  ? `Window ready: full ${displaySettings.historySec}s rolling view active.`
                  : `Loading window from left: ${windowFillPct}% of ${displaySettings.historySec}s filled.`}
              </p>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col gap-2 pt-0">
            {activation.length > 0 ? (
              <p className="text-[11px] text-muted-foreground">
                Activation data is present ({activation.length} points).
              </p>
            ) : null}
            {predictionSegments.length > 0 ? (
              <div className="shrink-0 px-1">
                <p className="mb-1 text-[11px] text-muted-foreground">Prediction timeline</p>
                <div className="flex h-3 overflow-hidden rounded bg-muted">
                  {predictionSegments.map((segment, idx) => {
                    const duration = Math.max(0.001, segment.endSec - segment.startSec);
                    const pct = Math.max(0.2, (duration / Math.max(0.001, livePreview?.historySec ?? 1)) * 100);
                    return (
                      <div
                        key={`${segment.label}-${idx}-${segment.startSec.toFixed(2)}`}
                        className={predictionColor(segment.label)}
                        style={{ width: `${pct}%` }}
                        title={`${segment.label} (${(segment.confidence * 100).toFixed(1)}%)`}
                      />
                    );
                  })}
                </div>
              </div>
            ) : null}
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <StackedChannelCharts
                channels={livePreview!.channels ?? []}
                samplesPerChannel={chartSamplesPerChannel}
                onSampleClick={() => {}}
                segmentHighlight={NO_SEGMENT_HIGHLIGHT}
                chartScaling={chartScaling}
                timeAxisMode="seconds"
                sampleRateHz={livePreview!.displaySampleRateHz ?? livePreview!.sampleRateHz}
              />
              {Array.isArray(livePreview?.auxChannel) && livePreview!.auxChannel.length > 0 ? (
                <div className="shrink-0" style={{ height: 72 }}>
                  <p className="mb-0.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    AUX (0–1)
                  </p>
                  <StackedChannelCharts
                    channels={[livePreview!.auxChannel]}
                    samplesPerChannel={chartSamplesPerChannel}
                    onSampleClick={() => {}}
                    segmentHighlight={NO_SEGMENT_HIGHLIGHT}
                    chartScaling={{
                      ...chartScaling,
                      yRangeMode: "globalMinMax",
                      rangePaddingPct: 5,
                    }}
                    timeAxisMode="seconds"
                    sampleRateHz={livePreview!.displaySampleRateHz ?? livePreview!.sampleRateHz}
                  />
                </div>
              ) : null}
            </div>
            </CardContent>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <Activity className="h-12 w-12 opacity-30" />
            <p className="text-sm">Waiting for decoded EMG frames…</p>
            <p className="text-xs">{status}</p>
            <p className="text-xs max-w-md">
              Start the MEACS listener (<code className="rounded bg-muted px-1">cd app-ts &amp;&amp; npm run dev</code>) and connect
              the device. Handshake completes, then binary frames fill this chart.
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
