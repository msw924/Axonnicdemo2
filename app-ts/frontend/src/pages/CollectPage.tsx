import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { CANONICAL_MOVEMENTS } from "@/lib/movementLabels";

const PREP_SEC = 3;
const HOLD_SEC = 3;
const REST_SEC = 2;

type Phase = "setup" | "prep" | "hold" | "rest" | "done";

type SavedCounts = Record<string, number>;
type ErrorLog = { label: string; message: string }[];

function buildQueue(labels: readonly string[], repsPerLabel: number): string[] {
  const queue: string[] = [];
  for (let r = 0; r < repsPerLabel; r++) {
    const round = [...labels];
    for (let i = round.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [round[i], round[j]] = [round[j]!, round[i]!];
    }
    queue.push(...round);
  }
  return queue;
}

function ProgressBar({ pct, colorClass }: { pct: number; colorClass: string }) {
  return (
    <div className="h-3 w-full rounded-full bg-black/10 overflow-hidden">
      <div
        className={cn("h-full rounded-full transition-none", colorClass)}
        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
      />
    </div>
  );
}

export function CollectPage() {
  const [canonicalLabels, setCanonicalLabels] = useState<readonly string[]>(CANONICAL_MOVEMENTS);
  const [repsPerLabel, setRepsPerLabel] = useState(10);
  const [phase, setPhase] = useState<Phase>("setup");
  const [queue, setQueue] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [phaseElapsed, setPhaseElapsed] = useState(0);
  const [savedCounts, setSavedCounts] = useState<SavedCounts>({});
  const [errors, setErrors] = useState<ErrorLog>([]);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const phaseRef = useRef<Phase>("setup");
  const queueIndexRef = useRef(0);
  const queueRef = useRef<string[]>([]);
  phaseRef.current = phase;
  queueIndexRef.current = queueIndex;
  queueRef.current = queue;

  useEffect(() => {
    fetch("/api/labels")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { labels?: string[] } | null) => {
        if (Array.isArray(data?.labels) && data.labels.length > 0) {
          setCanonicalLabels(data.labels);
        }
      })
      .catch(() => {});
  }, []);

  const captureSegment = useCallback((label: string) => {
    fetch("/api/collect/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label, durationMs: HOLD_SEC * 1000 }),
    })
      .then((r) => r.json())
      .then((data: { saved?: boolean; error?: string }) => {
        if (data.saved) {
          setSavedCounts((prev) => ({ ...prev, [label]: (prev[label] ?? 0) + 1 }));
        } else {
          setErrors((prev) => [...prev, { label, message: data.error ?? "Unknown error" }]);
        }
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Network error";
        setErrors((prev) => [...prev, { label, message: msg }]);
      });
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const advancePhase = useCallback(() => {
    const currentPhase = phaseRef.current;
    const currentIndex = queueIndexRef.current;
    const currentQueue = queueRef.current;

    if (currentPhase === "prep") {
      setPhase("hold");
      setPhaseElapsed(0);
    } else if (currentPhase === "hold") {
      const label = currentQueue[currentIndex] ?? "";
      captureSegment(label);
      setPhase("rest");
      setPhaseElapsed(0);
    } else if (currentPhase === "rest") {
      const nextIndex = currentIndex + 1;
      if (nextIndex >= currentQueue.length) {
        setPhase("done");
        stopTimer();
      } else {
        setQueueIndex(nextIndex);
        setPhase("prep");
        setPhaseElapsed(0);
      }
    }
  }, [captureSegment, stopTimer]);

  useEffect(() => {
    if (phase === "setup" || phase === "done") return;

    const phaseDuration = phase === "prep" ? PREP_SEC : phase === "hold" ? HOLD_SEC : REST_SEC;
    const tickMs = 50;

    timerRef.current = setInterval(() => {
      setPhaseElapsed((prev) => {
        const next = prev + tickMs / 1000;
        if (next >= phaseDuration) {
          advancePhase();
          return 0;
        }
        return next;
      });
    }, tickMs);

    return () => stopTimer();
  }, [phase, advancePhase, stopTimer]);

  const startSession = useCallback(() => {
    const q = buildQueue(canonicalLabels, repsPerLabel);
    setQueue(q);
    setQueueIndex(0);
    setSavedCounts({});
    setErrors([]);
    setPhaseElapsed(0);
    setPhase("prep");
  }, [canonicalLabels, repsPerLabel]);

  const stopSession = useCallback(() => {
    stopTimer();
    setPhase("setup");
  }, [stopTimer]);

  const currentLabel = queue[queueIndex] ?? "";
  const totalItems = queue.length;
  const completedItems = queueIndex + (phase === "rest" || phase === "done" ? 1 : 0);

  if (phase === "setup") {
    return (
      <div className="flex flex-col items-center justify-center min-h-full p-8 gap-6">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Guided Collection</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="text-sm text-muted-foreground">
              Labels: {canonicalLabels.join(", ")}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="reps">Reps per label</Label>
              <Input
                id="reps"
                type="number"
                min={1}
                max={100}
                value={repsPerLabel}
                onChange={(e) => setRepsPerLabel(Math.max(1, parseInt(e.target.value) || 1))}
              />
              <div className="text-xs text-muted-foreground">
                {canonicalLabels.length * repsPerLabel} total segments &nbsp;·&nbsp;
                ~{Math.round((canonicalLabels.length * repsPerLabel * (PREP_SEC + HOLD_SEC + REST_SEC)) / 60)} min
              </div>
            </div>
            <div className="text-xs text-muted-foreground border rounded-md p-3 space-y-1">
              <div>Each prompt: <strong>{PREP_SEC}s</strong> get ready → <strong>{HOLD_SEC}s</strong> hold → <strong>{REST_SEC}s</strong> rest</div>
              <div>MEACS must be connected and streaming before starting.</div>
            </div>
            <Button onClick={startSession} className="w-full">Start session</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (phase === "done") {
    const totalSaved = Object.values(savedCounts).reduce((a, b) => a + b, 0);
    return (
      <div className="flex flex-col items-center justify-center min-h-full p-8 gap-6">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Session complete</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="text-sm font-medium">{totalSaved} segments saved</div>
            <div className="space-y-1">
              {canonicalLabels.map((label) => (
                <div key={label} className="flex justify-between text-sm">
                  <span className="text-muted-foreground">{label}</span>
                  <span>{savedCounts[label] ?? 0}</span>
                </div>
              ))}
            </div>
            {errors.length > 0 && (
              <div className="text-xs text-destructive border border-destructive/30 rounded-md p-2 space-y-0.5">
                <div className="font-medium">{errors.length} capture error(s):</div>
                {errors.slice(0, 5).map((e, i) => (
                  <div key={i}>{e.label}: {e.message}</div>
                ))}
              </div>
            )}
            <Button onClick={startSession} className="w-full">Run another session</Button>
            <Button variant="outline" onClick={() => setPhase("setup")} className="w-full">Back to setup</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Active session — prep / hold / rest
  const phaseDuration = phase === "prep" ? PREP_SEC : phase === "hold" ? HOLD_SEC : REST_SEC;
  const phasePct = (phaseElapsed / phaseDuration) * 100;

  const bgClass =
    phase === "prep" ? "bg-muted" :
    phase === "hold" ? "bg-green-50 dark:bg-green-950" :
    "bg-background";

  const progressColor =
    phase === "prep" ? "bg-muted-foreground" :
    phase === "hold" ? "bg-green-500" :
    "bg-border";

  return (
    <div className={cn("flex flex-col min-h-full", bgClass)}>
      {/* Top bar */}
      <div className="flex items-center justify-between px-6 py-3 border-b">
        <div className="text-sm text-muted-foreground">
          {completedItems} / {totalItems}
        </div>
        <Button variant="ghost" size="sm" onClick={stopSession}>Stop</Button>
      </div>

      {/* Main content */}
      <div className="flex flex-1 flex-col items-center justify-center gap-8 p-8">
        {phase === "prep" && (
          <>
            <div className="text-sm font-medium text-muted-foreground uppercase tracking-widest">
              Get ready
            </div>
            <div className="text-5xl font-bold text-center">{currentLabel}</div>
            <div className="text-4xl font-mono text-muted-foreground">
              {Math.max(0, Math.ceil(PREP_SEC - phaseElapsed))}
            </div>
          </>
        )}

        {phase === "hold" && (
          <>
            <div className="text-sm font-bold uppercase tracking-widest text-green-600 dark:text-green-400">
              Hold still
            </div>
            <div className="text-5xl font-bold text-center">{currentLabel}</div>
            <div className="text-4xl font-mono text-green-600 dark:text-green-400">
              {Math.max(0, Math.ceil(HOLD_SEC - phaseElapsed))}
            </div>
          </>
        )}

        {phase === "rest" && (
          <>
            <div className="text-sm font-medium text-muted-foreground uppercase tracking-widest">
              Rest
            </div>
            <div className="text-2xl text-muted-foreground">Put it down</div>
          </>
        )}

        <div className="w-full max-w-xs">
          <ProgressBar pct={phasePct} colorClass={progressColor} />
        </div>
      </div>
    </div>
  );
}
