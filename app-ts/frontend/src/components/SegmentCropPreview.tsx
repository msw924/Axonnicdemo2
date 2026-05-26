import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StackedChannelCharts } from "@/components/StackedChannelCharts";
import { DEFAULT_CHART_SCALING, type ChartScalingState } from "@/lib/chartScaling";

const API = "/api/label";

type Props = {
  croppedPath: string;
  title: string;
  /** Full source path (wraps; not truncated). */
  sourcePath: string;
  sampleStart: number;
  sampleEnd: number;
  chartScaling?: ChartScalingState;
};

type CropLabelData = {
  channels: number[][];
  samplesPerChannel: number;
  timeBase?: "samples" | "seconds";
  sampleRateHz?: number;
  dualSplitIndex?: number;
  dualGroupLabels?: string[];
};

export function SegmentCropPreview({
  croppedPath,
  title,
  sourcePath,
  sampleStart,
  sampleEnd,
  chartScaling = DEFAULT_CHART_SCALING,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [data, setData] = useState<CropLabelData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting);
        if (hit) setVisible(true);
      },
      { root: null, rootMargin: "160px", threshold: 0 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    params.set("path", croppedPath);
    params.set("useAux", "false");
    fetch(`${API}/data?${params.toString()}`)
      .then(async (r) => {
        const json = (await r.json()) as CropLabelData & { error?: string };
        if (!r.ok) throw new Error(json.error || r.statusText);
        if (!json.channels?.length) throw new Error("No channels");
        return json;
      })
      .then((json) => {
        if (!cancelled) {
          setData(json);
          setError(null);
        }
      })
      .catch((e: Error) => {
        if (!cancelled) {
          setError(e.message);
          setData(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, croppedPath]);

  const noopClick = useCallback(() => {}, []);

  const timeAxis = data?.timeBase === "seconds" ? "seconds" : "samples";

  return (
    <Card ref={rootRef} className="flex min-w-0 flex-col">
      <CardHeader className="min-w-0 w-full shrink-0 space-y-1.5 px-3 pb-2.5 pt-2">
        <CardTitle className="line-clamp-2 text-xs font-medium leading-tight">{title}</CardTitle>
        <div className="w-full min-w-0 max-w-full space-y-1">
          <div
            className="w-full min-w-0 font-mono text-[10px] leading-snug text-muted-foreground"
            style={{ wordBreak: "break-all", overflowWrap: "anywhere" }}
          >
            {sourcePath}
          </div>
          <div className="text-[10px] text-muted-foreground">
            samples {sampleStart}–{sampleEnd}
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-1 pb-2 pt-0">
        {!visible ? (
          <div className="flex h-[180px] items-center justify-center px-2 text-center text-xs text-muted-foreground">
            Scroll to load preview…
          </div>
        ) : loading ? (
          <div className="flex h-[180px] items-center justify-center text-xs text-muted-foreground">Loading…</div>
        ) : error ? (
          <div className="flex h-[180px] items-center justify-center px-2 text-center text-xs text-destructive">
            {error}
          </div>
        ) : data ? (
          <div className="relative h-[180px] min-h-[180px] overflow-hidden">
            <div className="absolute inset-0 flex min-h-0">
              <StackedChannelCharts
                channels={data.channels}
                samplesPerChannel={data.samplesPerChannel}
                onSampleClick={noopClick}
                hoverForSelection={false}
                segmentHighlight={{ start: null, end: null }}
                chartScaling={chartScaling}
                timeAxisMode={timeAxis}
                sampleRateHz={data.sampleRateHz}
                dualSplitIndex={data.dualSplitIndex}
                dualGroupLabels={data.dualGroupLabels}
                liveDemoOverlays={{
                  enabled: false,
                  sampleRateHz: 1,
                  pulseSec: null,
                  nominalWindows: [],
                }}
              />
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
