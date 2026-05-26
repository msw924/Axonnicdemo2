import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Chart as ChartJS,
  Decimation,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  Tooltip,
  Legend,
} from "chart.js";
import { getRelativePosition } from "chart.js/helpers";
import { Line } from "react-chartjs-2";
import type { LogScaleMode } from "@/lib/signalTransform";
import { transformChannel } from "@/lib/signalTransform";
import type { ChartScalingState } from "@/lib/chartScaling";
import {
  resolveSampleWindow,
  sliceChannelsWindow,
  resolveYRange,
  resolvePerChannelAutoYRange,
} from "@/lib/chartScaling";
import { getRowHeightPx } from "@/lib/channelStackLayout";
import { segmentHighlightPlugin, type SegmentHighlightOpts } from "@/lib/segmentHighlightPlugin";
import {
  savedSegmentsOverlayPlugin,
  type SavedSegmentRange,
} from "@/lib/savedSegmentsOverlayPlugin";
import { liveDemoOverlaysPlugin, type LiveDemoOverlayPluginOpts } from "@/lib/liveDemoOverlaysPlugin";
import { LiveDemoStackOverlay } from "@/components/LiveDemoStackOverlay";
import { channelColor, channelBgColor, GRID_COLOR, TICK_COLOR } from "@/lib/colors";

ChartJS.register(
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  Tooltip,
  Legend,
  Decimation,
  savedSegmentsOverlayPlugin,
  segmentHighlightPlugin,
  liveDemoOverlaysPlugin
);

const CHART_LAYOUT = { padding: { top: 0, bottom: 0, left: 0, right: 0 } };

/** Max points per channel before Chart.js LTTB decimation kicks in (see plugins.decimation). */
const DECIMATION_SAMPLE_THRESHOLD = 2000;
const DECIMATION_MAX_SAMPLES = 1600;
/** Cap dense {x,y} objects built per channel before passing data to Chart.js (main-thread cost). */
const MAX_EXPLICIT_POINTS_PER_CHANNEL = 12000;

type Props = {
  channels: number[][];
  samplesPerChannel: number;
  onSampleClick: (sampleIndex: number) => void;
  /** While selecting end sample: reports sample under cursor (or null when leaving chart). */
  onSampleHover?: (sampleIndex: number | null) => void;
  /** When false, hover callbacks are not attached. */
  hoverForSelection?: boolean;
  /** Absolute sample indices for highlight lines (min/max of selection). */
  segmentHighlight: SegmentHighlightOpts;
  chartScaling: ChartScalingState;
  /** Live demo `.sig`: show seconds on the shared X axis (sample indices internally). */
  timeAxisMode?: "samples" | "seconds";
  sampleRateHz?: number;
  liveDemoOverlays?: LiveDemoOverlayPluginOpts;
  /** In dual mode, insert a section label before this channel index (e.g. 32 for DA2). */
  dualSplitIndex?: number;
  dualGroupLabels?: string[];
  /** Pan the visible sample window horizontally (samples delta). Label page only. */
  onHorizontalPanDelta?: (deltaSamples: number) => void;
  /** Saved manifest ranges for current source(s); drawn as muted bands under the active selection. */
  savedSegmentRanges?: SavedSegmentRange[];
};

const PAN_DRAG_THRESHOLD_PX = 12;
/** Ignore sub-pixel noise from trackpads before mapping wheel delta to samples. */
const WHEEL_SCROLL_PIXEL_EPSILON = 0.5;
/** Used when `WheelEvent.deltaMode` is `DOM_DELTA_LINE`. */
const WHEEL_LINE_HEIGHT_PX = 32;

function resolveChartCanvasFromPointerTarget(
  wrap: HTMLDivElement,
  target: EventTarget | null
): HTMLCanvasElement | null {
  if (target instanceof HTMLCanvasElement && ChartJS.getChart(target)) {
    return target;
  }
  const nested = wrap.querySelector("canvas");
  if (nested instanceof HTMLCanvasElement && ChartJS.getChart(nested)) {
    return nested;
  }
  return null;
}

function findChartCanvasFromEventTarget(
  root: Element,
  target: EventTarget | null
): HTMLCanvasElement | null {
  let node: Element | null =
    target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  while (node && root.contains(node)) {
    if (node instanceof HTMLCanvasElement && ChartJS.getChart(node)) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function wheelScrollPixelsToSamples(
  chart: ChartJS,
  scrollPixels: number,
  deltaMode: number,
  lineHeightPx: number,
  pageHeightPx: number
): number {
  let px = scrollPixels;
  if (deltaMode === WheelEvent.DOM_DELTA_LINE) {
    px *= lineHeightPx;
  } else if (deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    px *= pageHeightPx;
  }
  if (Math.abs(px) < WHEEL_SCROLL_PIXEL_EPSILON) return 0;
  const ca = chart.chartArea;
  const width = Math.max(1, ca.right - ca.left);
  const xScale = chart.scales.x;
  const span = (xScale.max as number) - (xScale.min as number) + 1;
  return Math.round((px / width) * span);
}

function sampleIndexFromPointerEvent(chart: ChartJS, e: PointerEvent, nSamples: number): number {
  const pos = getRelativePosition(e, chart);
  const xScale = chart.scales.x;
  const val = xScale.getValueForPixel(pos.x);
  const sampleIndex = Math.round(Number(val));
  if (sampleIndex < 0) return 0;
  if (sampleIndex >= nSamples) return nSamples - 1;
  return sampleIndex;
}

function StackedChannelChartsInner({
  channels,
  samplesPerChannel,
  onSampleClick,
  onSampleHover,
  hoverForSelection = false,
  segmentHighlight,
  chartScaling,
  timeAxisMode = "samples",
  sampleRateHz,
  liveDemoOverlays,
  dualSplitIndex,
  dualGroupLabels,
  onHorizontalPanDelta,
  savedSegmentRanges,
}: Props) {
  const logScaleMode: LogScaleMode = chartScaling.logScaleMode;
  const containerRef = useRef<HTMLDivElement>(null);
  const chartScrollAreaRef = useRef<HTMLDivElement>(null);
  const [containerHeight, setContainerHeight] = useState(0);
  const [isSmallScreen, setIsSmallScreen] = useState(false);

  const clickRafRef = useRef<number | null>(null);
  const pendingClickSampleRef = useRef<number | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverSampleRef = useRef<number | null>(null);
  const lastHoverSentRef = useRef<number | null | undefined>(undefined);

  const panRafRef = useRef<number | null>(null);
  const pendingPanDeltaRef = useRef(0);
  const onHorizontalPanDeltaRef = useRef(onHorizontalPanDelta);
  useEffect(() => {
    onHorizontalPanDeltaRef.current = onHorizontalPanDelta;
  }, [onHorizontalPanDelta]);

  const flushClick = useCallback(() => {
    clickRafRef.current = null;
    const s = pendingClickSampleRef.current;
    pendingClickSampleRef.current = null;
    if (s !== null) onSampleClick(s);
  }, [onSampleClick]);

  const scheduleClick = useCallback(
    (sampleIndex: number) => {
      pendingClickSampleRef.current = sampleIndex;
      if (clickRafRef.current === null) {
        clickRafRef.current = requestAnimationFrame(flushClick);
      }
    },
    [flushClick]
  );

  const flushHover = useCallback(() => {
    hoverRafRef.current = null;
    if (!onSampleHover) return;
    const s = pendingHoverSampleRef.current;
    if (s === lastHoverSentRef.current) return;
    lastHoverSentRef.current = s;
    onSampleHover(s);
  }, [onSampleHover]);

  const scheduleHover = useCallback(
    (sampleIndex: number | null) => {
      pendingHoverSampleRef.current = sampleIndex;
      if (hoverRafRef.current === null) {
        hoverRafRef.current = requestAnimationFrame(flushHover);
      }
    },
    [flushHover]
  );

  const flushPan = useCallback(() => {
    panRafRef.current = null;
    const d = pendingPanDeltaRef.current;
    pendingPanDeltaRef.current = 0;
    if (d !== 0) onHorizontalPanDeltaRef.current?.(d);
  }, []);

  const schedulePan = useCallback(
    (deltaSamples: number) => {
      pendingPanDeltaRef.current += deltaSamples;
      if (panRafRef.current === null) {
        panRafRef.current = requestAnimationFrame(flushPan);
      }
    },
    [flushPan]
  );

  const onChartPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!onHorizontalPanDelta || e.button !== 0) return;
      const t = resolveChartCanvasFromPointerTarget(e.currentTarget, e.target);
      if (!t) return;
      const chart = ChartJS.getChart(t);
      if (!chart) return;
      e.preventDefault();
      e.stopPropagation();
      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      let lastX = e.clientX;
      let panActive = false;
      try {
        t.setPointerCapture(pointerId);
      } catch {
        /* ignore */
      }

      const cleanup = () => {
        t.removeEventListener("pointermove", onMove);
        t.removeEventListener("pointerup", onUp);
        t.removeEventListener("pointercancel", onCancel);
        try {
          if (t.hasPointerCapture(pointerId)) {
            t.releasePointerCapture(pointerId);
          }
        } catch {
          /* ignore */
        }
      };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const ch = ChartJS.getChart(t);
        if (!ch) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!panActive) {
          if (Math.hypot(dx, dy) > PAN_DRAG_THRESHOLD_PX) {
            panActive = true;
          }
        }
        if (panActive) {
          ev.preventDefault();
          const ca = ch.chartArea;
          const width = Math.max(1, ca.right - ca.left);
          const xScale = ch.scales.x;
          const span = (xScale.max as number) - (xScale.min as number) + 1;
          const stepDx = ev.clientX - lastX;
          lastX = ev.clientX;
          const deltaSamples = -Math.round((stepDx / width) * span);
          if (deltaSamples !== 0) schedulePan(deltaSamples);
        }
      };

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const ch = ChartJS.getChart(t);
        if (panRafRef.current !== null) {
          cancelAnimationFrame(panRafRef.current);
          panRafRef.current = null;
        }
        const pending = pendingPanDeltaRef.current;
        pendingPanDeltaRef.current = 0;
        if (pending !== 0) onHorizontalPanDeltaRef.current?.(pending);
        cleanup();
        if (!panActive && ch) {
          const sample = sampleIndexFromPointerEvent(ch, ev, samplesPerChannel);
          scheduleClick(sample);
        }
      };

      const onCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (panRafRef.current !== null) {
          cancelAnimationFrame(panRafRef.current);
          panRafRef.current = null;
        }
        const pending = pendingPanDeltaRef.current;
        pendingPanDeltaRef.current = 0;
        if (pending !== 0) onHorizontalPanDeltaRef.current?.(pending);
        cleanup();
      };

      t.addEventListener("pointermove", onMove, { passive: false });
      t.addEventListener("pointerup", onUp);
      t.addEventListener("pointercancel", onCancel);
    },
    [onHorizontalPanDelta, samplesPerChannel, scheduleClick, schedulePan]
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const set = () => setIsSmallScreen(mq.matches);
    set();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", set);
      return () => mq.removeEventListener("change", set);
    }
    mq.addListener(set);
    return () => mq.removeListener(set);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const readHeight = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setContainerHeight(h);
    };
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? 0;
      if (h > 0) setContainerHeight(h);
    });
    ro.observe(el);
    readHeight();
    const raf = requestAnimationFrame(() => {
      readHeight();
      requestAnimationFrame(readHeight);
    });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [channels.length, samplesPerChannel]);

  const { start: winStart, end: winEnd } = useMemo(
    () =>
      resolveSampleWindow(
        samplesPerChannel,
        chartScaling.sampleWindowMin,
        chartScaling.sampleWindowMax
      ),
    [
      samplesPerChannel,
      chartScaling.sampleWindowMin,
      chartScaling.sampleWindowMax,
    ]
  );

  const windowPointCount = winEnd - winStart + 1;
  const useDecimation = windowPointCount > DECIMATION_SAMPLE_THRESHOLD;

  useEffect(() => {
    const scrollRoot = chartScrollAreaRef.current;
    if (!scrollRoot || !onHorizontalPanDelta) return;

    const onWheel = (ev: WheelEvent) => {
      if (ev.ctrlKey) return;
      const winSpan = winEnd - winStart + 1;
      if (winSpan >= samplesPerChannel) return;

      const target = ev.target;
      if (!(target instanceof Node) || !scrollRoot.contains(target)) return;

      const canvasEl = findChartCanvasFromEventTarget(scrollRoot, target);
      if (!canvasEl) return;
      const chart = ChartJS.getChart(canvasEl);
      if (!chart) return;

      let scrollPixels = ev.deltaX;
      if (ev.shiftKey && Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
        scrollPixels = ev.deltaY;
      }
      if (Math.abs(scrollPixels) < 1e-9 && Math.abs(ev.deltaX) < 1e-9) return;

      const deltaSamples = wheelScrollPixelsToSamples(
        chart,
        scrollPixels,
        ev.deltaMode,
        WHEEL_LINE_HEIGHT_PX,
        scrollRoot.clientHeight
      );
      if (deltaSamples === 0) return;
      ev.preventDefault();
      schedulePan(deltaSamples);
    };

    scrollRoot.addEventListener("wheel", onWheel, { passive: false });
    return () => scrollRoot.removeEventListener("wheel", onWheel);
  }, [
    onHorizontalPanDelta,
    samplesPerChannel,
    winStart,
    winEnd,
    schedulePan,
  ]);

  const slicedRaw = useMemo(
    () => sliceChannelsWindow(channels, winStart, winEnd),
    [channels, winStart, winEnd]
  );

  const transformedSliced = useMemo(() => {
    return slicedRaw.map((ch) => transformChannel(ch, logScaleMode));
  }, [slicedRaw, logScaleMode]);

  const yRange = useMemo(
    () =>
      resolveYRange(transformedSliced, {
        yRangeMode: chartScaling.yRangeMode,
        rangePaddingPct: chartScaling.rangePaddingPct,
        verticalZoom: chartScaling.verticalZoom,
      }),
    [
      transformedSliced,
      chartScaling.yRangeMode,
      chartScaling.rangePaddingPct,
      chartScaling.verticalZoom,
    ]
  );

  const rowHeightPx = useMemo(
    () =>
      getRowHeightPx(
        containerHeight || 400,
        channels.length,
        isSmallScreen
      ),
    [containerHeight, channels.length, isSmallScreen]
  );

  const fs = sampleRateHz && sampleRateHz > 0 ? sampleRateHz : undefined;
  const showSeconds = timeAxisMode === "seconds" && fs !== undefined;

  const overlayPluginConfig: LiveDemoOverlayPluginOpts = useMemo(
    () => ({
      ...(liveDemoOverlays ?? {
        enabled: false,
        sampleRateHz: 1,
        pulseSec: null,
        nominalWindows: [],
        startMarkers: [],
      }),
      enabled: false,
    }),
    [liveDemoOverlays]
  );

  const showLiveDemoStackOverlay = Boolean(
    liveDemoOverlays?.enabled && showSeconds && fs
  );

  const datasetsForChannel = useMemo(() => {
    return transformedSliced.map((channelData) => {
      const len = channelData.length;
      if (len <= MAX_EXPLICIT_POINTS_PER_CHANNEL) {
        return channelData.map((y, i) => ({ x: winStart + i, y }));
      }
      const stride = Math.ceil(len / MAX_EXPLICIT_POINTS_PER_CHANNEL);
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < len; i += stride) {
        pts.push({ x: winStart + i, y: channelData[i]! });
      }
      const lastIdx = len - 1;
      const lastX = winStart + lastIdx;
      if (pts.length === 0 || pts[pts.length - 1]!.x !== lastX) {
        pts.push({ x: lastX, y: channelData[lastIdx]! });
      }
      return pts;
    });
  }, [transformedSliced, winStart]);

  const segmentPluginOpts = useMemo(
    () => ({
      savedSegmentsOverlay: {
        ranges: savedSegmentRanges ?? [],
      },
      segmentHighlight: {
        start: segmentHighlight.start,
        end: segmentHighlight.end,
      },
      liveDemoOverlays: overlayPluginConfig,
    }),
    [
      savedSegmentRanges,
      segmentHighlight.start,
      segmentHighlight.end,
      overlayPluginConfig,
    ]
  );

  return (
    <div
      ref={containerRef}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border bg-card"
      role="img"
      aria-label="Per-channel signal preview"
      onPointerLeave={() => {
        if (hoverForSelection && onSampleHover) scheduleHover(null);
      }}
    >
      <div ref={chartScrollAreaRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="relative">
          {showLiveDemoStackOverlay && liveDemoOverlays && fs ? (
            <LiveDemoStackOverlay
              enabled
              sampleRateHz={fs}
              winStart={winStart}
              winEnd={winEnd}
              pulseSec={liveDemoOverlays.pulseSec}
              startMarkers={liveDemoOverlays.startMarkers ?? []}
            />
          ) : null}
          {dualSplitIndex != null && dualSplitIndex > 0 && dualGroupLabels?.[0] ? (
            <div className="shrink-0 border-b border-border/60 bg-muted/40 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {dualGroupLabels[0]}
            </div>
          ) : null}
          {channels.map((_, channelIndex) => {
          const isLast = channelIndex === channels.length - 1;
          const dataPoints = datasetsForChannel[channelIndex] ?? [];
          const yBounds =
            yRange.mode === "fixed"
              ? { min: yRange.min, max: yRange.max }
              : resolvePerChannelAutoYRange(
                  transformedSliced[channelIndex] ?? [],
                  chartScaling.rangePaddingPct,
                  chartScaling.verticalZoom
                );
          const yScale = {
            min: yBounds.min,
            max: yBounds.max,
            display: true,
            ticks: { display: false, padding: 0 },
            grid: {
              display: true,
              color: GRID_COLOR,
              lineWidth: 0.5,
            },
            border: { display: false },
          };

          return (
            <Fragment key={channelIndex}>
              {dualSplitIndex != null &&
              dualSplitIndex > 0 &&
              channelIndex === dualSplitIndex &&
              dualGroupLabels?.[1] ? (
                <div className="shrink-0 border-b border-border/60 bg-muted/40 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {dualGroupLabels[1]}
                </div>
              ) : null}
              <div
                className="flex min-h-0 items-stretch border-b border-border/50 last:border-b-0"
                style={{ height: rowHeightPx }}
              >
              <div className="flex w-9 shrink-0 items-center justify-end border-r border-border/60 bg-muted/60 px-0.5 text-[8px] font-medium leading-none text-muted-foreground">
                Ch{channelIndex}
              </div>
              <div
                className="relative min-h-0 min-w-0 flex-1"
                style={
                  onHorizontalPanDelta && windowPointCount < samplesPerChannel
                    ? { touchAction: "pan-y" as const }
                    : undefined
                }
                onPointerDown={onHorizontalPanDelta ? onChartPointerDown : undefined}
              >
                <Line
                  key={`ch-${channelIndex}`}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: false,
                    parsing: false,
                    normalized: true,
                    layout: CHART_LAYOUT,
                    interaction: { mode: "index" as const, intersect: false },
                    plugins: {
                      legend: { display: false },
                      tooltip: { enabled: false },
                      decimation: useDecimation
                        ? {
                            enabled: true,
                            algorithm: "lttb",
                            samples: DECIMATION_MAX_SAMPLES,
                            /** Below Chart.js default (4×px width); decimate when visible count exceeds this. */
                            threshold: 800,
                          }
                        : { enabled: false },
                      ...({
                        savedSegmentsOverlay: segmentPluginOpts.savedSegmentsOverlay,
                        segmentHighlight: segmentPluginOpts.segmentHighlight,
                        liveDemoOverlays: segmentPluginOpts.liveDemoOverlays,
                      } as Record<string, unknown>),
                    },
                    scales: {
                      x: {
                        type: "linear",
                        min: winStart,
                        max: winEnd,
                        display: true,
                        title: isLast
                          ? {
                              display: true,
                              text: showSeconds ? "Time (s)" : "Sample",
                              font: { size: 10 },
                              color: TICK_COLOR,
                              padding: { top: 2 },
                            }
                          : { display: false },
                        ticks: {
                          display: isLast,
                          maxRotation: 0,
                          autoSkip: true,
                          maxTicksLimit: 10,
                          font: { size: 9 },
                          color: TICK_COLOR,
                          padding: 0,
                          callback: showSeconds
                            ? (tickValue: string | number) =>
                                (Number(tickValue) / (fs as number)).toFixed(2)
                            : undefined,
                        },
                        grid: {
                          display: true,
                          color: GRID_COLOR,
                          lineWidth: 0.5,
                          drawTicks: isLast,
                        },
                        border: { display: false },
                      },
                      y: yScale,
                    },
                    onHover:
                      hoverForSelection && onSampleHover
                        ? (event, _elements, chart) => {
                            const pos = getRelativePosition(event, chart);
                            const xScale = chart.scales.x;
                            const val = xScale.getValueForPixel(pos.x);
                            const sampleIndex = Math.round(Number(val));
                            if (
                              sampleIndex >= 0 &&
                              sampleIndex < samplesPerChannel
                            ) {
                              scheduleHover(sampleIndex);
                            }
                          }
                        : undefined,
                    onClick:
                      onHorizontalPanDelta
                        ? undefined
                        : (event, _elements, chart) => {
                            const pos = getRelativePosition(event, chart);
                            const xScale = chart.scales.x;
                            const val = xScale.getValueForPixel(pos.x);
                            const sampleIndex = Math.round(Number(val));
                            if (
                              sampleIndex >= 0 &&
                              sampleIndex < samplesPerChannel
                            ) {
                              scheduleClick(sampleIndex);
                            }
                          },
                  }}
                  data={{
                    datasets: [
                      {
                        label: `Ch${channelIndex}`,
                        data: dataPoints,
                        borderColor: channelColor(channelIndex),
                        backgroundColor: channelBgColor(channelIndex),
                        borderWidth: 0.3,
                        pointRadius: 0,
                        tension: 0,
                      },
                    ],
                  }}
                />
              </div>
            </div>
            </Fragment>
          );
        })}
        </div>
      </div>
    </div>
  );
}

export const StackedChannelCharts = memo(StackedChannelChartsInner);
