import { useMemo } from "react";

export type LiveDemoStackOverlayProps = {
  enabled: boolean;
  sampleRateHz: number;
  winStart: number;
  winEnd: number;
  pulseSec: { startSec: number; endSec: number } | null | undefined;
  startMarkers: { label?: string; startSec: number; source?: "manual" | "derived" }[];
};

function sampleFromSec(sec: number, fs: number): number {
  return sec * fs;
}

/** Map sample to 0–100% x; return null if entirely outside [winStart, winEnd]. */
function xPercentClamped(sample: number, winStart: number, winEnd: number): number | null {
  const span = winEnd - winStart;
  if (span <= 0) return null;
  const t = ((sample - winStart) / span) * 100;
  if (t < 0 || t > 100) return null;
  return t;
}

/**
 * Full-height overlay: AUX pulse + movement start guide lines.
 */
export function LiveDemoStackOverlay({
  enabled,
  sampleRateHz,
  winStart,
  winEnd,
  pulseSec,
  startMarkers,
}: LiveDemoStackOverlayProps) {
  const pulseLines = useMemo(() => {
    if (!enabled || sampleRateHz <= 0 || !pulseSec) return [];
    const fs = sampleRateHz;
    const pts: { x: number; key: string }[] = [];
    for (const sec of [pulseSec.startSec, pulseSec.endSec]) {
      const s = sampleFromSec(sec, fs);
      const p = xPercentClamped(s, winStart, winEnd);
      if (p !== null) pts.push({ x: p, key: `pulse-${sec}` });
    }
    return pts;
  }, [enabled, sampleRateHz, winStart, winEnd, pulseSec]);

  const markerLines = useMemo(() => {
    if (!enabled || sampleRateHz <= 0) return [];
    const fs = sampleRateHz;
    const lines: { x: number; key: string; source?: "manual" | "derived" }[] = [];
    for (let i = 0; i < startMarkers.length; i++) {
      const marker = startMarkers[i];
      const sample = sampleFromSec(marker.startSec, fs);
      const p = xPercentClamped(sample, winStart, winEnd);
      if (p !== null) {
        lines.push({ x: p, key: `m${i}-s`, source: marker.source });
      }
    }
    return lines;
  }, [enabled, sampleRateHz, winStart, winEnd, startMarkers]);

  const labelPositions = useMemo(() => {
    if (!enabled || sampleRateHz <= 0) return [];
    const fs = sampleRateHz;
    return startMarkers
      .map((m, i) => {
        const s = sampleFromSec(m.startSec, fs);
        const p = xPercentClamped(s, winStart, winEnd);
        if (p === null) return null;
        return { leftPct: p, label: m.label, key: `lbl-${i}` };
      })
      .filter((x): x is { leftPct: number; label: string; key: string } => x !== null);
  }, [enabled, sampleRateHz, winStart, winEnd, startMarkers]);

  if (!enabled || sampleRateHz <= 0) return null;

  return (
    <div className="pointer-events-none absolute bottom-0 left-9 right-0 top-0 z-10">
      <svg
        className="absolute inset-0 block h-full w-full"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden
      >
        {pulseLines.map((ln) => (
          <line
            key={ln.key}
            x1={ln.x}
            y1={0}
            x2={ln.x}
            y2={100}
            stroke="rgba(220, 50, 50, 0.75)"
            strokeWidth={0.35}
            vectorEffect="non-scaling-stroke"
            strokeDasharray="2 2"
          />
        ))}
        {markerLines.map((ln) => (
          <line
            key={ln.key}
            x1={ln.x}
            y1={0}
            x2={ln.x}
            y2={100}
            stroke={ln.source === "derived" ? "rgb(140, 140, 140)" : "rgb(115, 115, 115)"}
            strokeWidth={0.45}
            vectorEffect="non-scaling-stroke"
            strokeDasharray={ln.source === "derived" ? "3 2" : undefined}
          />
        ))}
      </svg>
      {labelPositions.map((lp) => (
        <div
          key={lp.key}
          className="absolute left-0 top-1 max-w-[7rem] -translate-x-1/2 truncate rounded-sm bg-background/75 px-1 text-[9px] leading-tight text-muted-foreground"
          style={{ left: `${lp.leftPct}%` }}
          title={lp.label ?? ""}
        >
          {lp.label ?? ""}
        </div>
      ))}
    </div>
  );
}
