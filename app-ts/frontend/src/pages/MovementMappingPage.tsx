import { useEffect, useRef, useState, useCallback } from "react";
import { Gamepad2, Keyboard, Play, Zap } from "lucide-react";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStatusPolling } from "@/hooks/useStatusPolling";

type KeyMode = "hold" | "tap";

type MovementMapping = {
  movement: string;
  keys: string[];
  mode: KeyMode;
  confidenceMin: number;
  enabled: boolean;
};

type KeyboardStatus = {
  enabled: boolean;
  activeMovement: string | null;
  heldKeys: string[];
};

type KeyEvent = { type: "keydown" | "keyup" | "connected" | "ping"; keys?: string[] };

type MappingRow = MovementMapping & {
  keysText: string;
  dirty: boolean;
};

function toRow(m: MovementMapping): MappingRow {
  return { ...m, keysText: m.keys.join(", "), dirty: false };
}

function parseKeys(text: string): string[] {
  return text
    .split(",")
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length > 0);
}

function toBrowserKey(k: string): string {
  const map: Record<string, string> = {
    space: " ", enter: "Enter", ctrl: "Control", shift: "Shift", alt: "Alt",
    esc: "Escape", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight",
    backspace: "Backspace", tab: "Tab", delete: "Delete", home: "Home", end: "End",
  };
  return map[k.toLowerCase()] ?? k.toLowerCase();
}

function toBrowserCode(k: string): string {
  const map: Record<string, string> = {
    space: "Space", enter: "Enter", ctrl: "ControlLeft", shift: "ShiftLeft", alt: "AltLeft",
    esc: "Escape", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight",
    backspace: "Backspace", tab: "Tab", delete: "Delete", home: "Home", end: "End",
  };
  const lower = k.toLowerCase();
  if (map[lower]) return map[lower];
  if (lower.length === 1) return `Key${lower.toUpperCase()}`;
  return k;
}

const QUICK_KEYS = [
  { label: "↑", value: "up" },
  { label: "↓", value: "down" },
  { label: "←", value: "left" },
  { label: "→", value: "right" },
  { label: "^", value: "ctrl", title: "Control (^)" },
  { label: "⎵", value: "space" },
];

type RowEditorProps = {
  row: MappingRow;
  liveMovement: string;
  onChange: (updated: MappingRow) => void;
};

// Translate a browser KeyboardEvent into the internal key name used by KEYCODE_MAP
function browserEventToKeyName(e: KeyboardEvent): string | null {
  const arrowMap: Record<string, string> = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  };
  if (arrowMap[e.key]) return arrowMap[e.key];
  if (e.key === " ") return "space";
  if (e.key === "Control") return "ctrl";
  if (e.key === "Shift") return "shift";
  if (e.key === "Alt") return "alt";
  if (e.key === "Meta") return "cmd";
  if (e.key === "Escape") return null; // cancel signal
  if (e.key === "Enter") return "enter";
  if (e.key === "Backspace") return "backspace";
  if (e.key === "Tab") return "tab";
  if (e.key.length === 1) return e.key.toLowerCase();
  return null;
}

function MappingRowEditor({ row, liveMovement, onChange }: RowEditorProps) {
  const isLive = liveMovement === row.movement;
  const missingKey = row.enabled && parseKeys(row.keysText).length === 0;
  const [capturing, setCapturing] = useState(false);

  function update(patch: Partial<MappingRow>) {
    onChange({ ...row, ...patch, dirty: true });
  }

  function pickQuickKey(value: string) {
    update({ keysText: value, keys: parseKeys(value) });
  }

  const startCapture = useCallback(() => setCapturing(true), []);

  useEffect(() => {
    if (!capturing) return;

    function onKeyDown(e: KeyboardEvent) {
      e.preventDefault();
      e.stopPropagation();
      const name = browserEventToKeyName(e);
      setCapturing(false);
      if (name) update({ keysText: name, keys: [name] });
    }

    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capturing, row]);

  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-md border p-3 transition-colors ${
        isLive ? "border-green-500/60 bg-green-500/5" : "border-border/50"
      }`}
    >
      <div className="flex items-center gap-2 min-w-[180px]">
        {isLive && <Zap className="h-3.5 w-3.5 text-green-500 shrink-0" />}
        <span className="text-sm font-medium truncate">{row.movement}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2 flex-1">
        <div className="flex flex-col gap-1 min-w-[120px]">
          <div className="flex gap-1">
            {QUICK_KEYS.map((qk) => (
              <button
                key={qk.value}
                title={qk.title ?? qk.value}
                onClick={() => pickQuickKey(qk.value)}
                className={`h-7 w-7 text-xs font-mono rounded border transition-colors flex items-center justify-center ${
                  row.keysText.trim() === qk.value
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-muted border-border hover:bg-muted/80"
                }`}
              >
                {qk.label}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            <Input
              className="h-7 text-xs font-mono flex-1"
              placeholder="up, ctrl, w…"
              value={capturing ? "" : row.keysText}
              readOnly={capturing}
              onChange={(e) => update({ keysText: e.target.value })}
              onBlur={() => update({ keys: parseKeys(row.keysText), keysText: row.keysText })}
            />
            <button
              onClick={startCapture}
              title="Click then press any key to capture"
              className={`h-7 px-2 text-[10px] rounded border transition-colors whitespace-nowrap ${
                capturing
                  ? "bg-yellow-500/20 border-yellow-500/60 text-yellow-600 animate-pulse"
                  : "bg-muted border-border hover:bg-muted/80 text-muted-foreground"
              }`}
            >
              {capturing ? "press key…" : "capture"}
            </button>
          </div>
          {missingKey && (
            <Badge variant="destructive" className="text-[10px] px-1.5 py-0 w-fit">
              missing key
            </Badge>
          )}
        </div>

        <Select value={row.mode} onValueChange={(v) => update({ mode: v as KeyMode })}>
          <SelectTrigger className="h-7 text-xs w-[110px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="hold" className="text-xs">Hold</SelectItem>
            <SelectItem value="tap" className="text-xs">Tap</SelectItem>
          </SelectContent>
        </Select>

        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground whitespace-nowrap">min conf.</span>
          <Input
            type="number"
            className="h-7 text-xs w-[70px]"
            min="0"
            max="1"
            step="0.05"
            value={row.confidenceMin}
            onChange={(e) => update({ confidenceMin: parseFloat(e.target.value) || 0 })}
          />
        </div>

        <button onClick={() => update({ enabled: !row.enabled })} className="ml-auto">
          <Badge variant={row.enabled ? "default" : "outline"} className="cursor-pointer text-xs">
            {row.enabled ? "Active" : "Inactive"}
          </Badge>
        </button>
      </div>
    </div>
  );
}

export function MovementMappingPage() {
  const [rows, setRows] = useState<MappingRow[]>([]);
  const [kbStatus, setKbStatus] = useState<KeyboardStatus>({ enabled: false, activeMovement: null, heldKeys: [] });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [testing, setTesting] = useState(false);
  const [lastSim, setLastSim] = useState<string | null>(null);
  const [activeKeys, setActiveKeys] = useState<Set<string>>(new Set());
  const [streamConnected, setStreamConnected] = useState(false);
  const sseRef = useRef<EventSource | null>(null);
  const { movement, confidence, probabilities, classes } = useStatusPolling(300);
  const hasDirty = rows.some((r) => r.dirty);
  const hasValidationError = rows.some((r) => r.enabled && parseKeys(r.keysText).length === 0);

  useEffect(() => {
    Promise.all([
      fetch(api("/api/movement-mappings")).then((r) => r.json() as Promise<{ mappings: MovementMapping[] }>),
      fetch(api("/api/keyboard/status")).then((r) => r.json() as Promise<KeyboardStatus>),
    ])
      .then(([mData, kData]) => {
        setRows((mData.mappings ?? []).map(toRow));
        setKbStatus(kData);
      })
      .catch(() => {});
  }, []);

  // SSE subscription — fires browser keyboard events and updates active key display
  useEffect(() => {
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
    setStreamConnected(false);
    setActiveKeys(new Set());

    if (!kbStatus.enabled) return;

    const source = new EventSource(api("/api/keyboard/stream"));
    sseRef.current = source;

    source.onmessage = (e: MessageEvent<string>) => {
      let data: KeyEvent;
      try { data = JSON.parse(e.data) as KeyEvent; } catch { return; }

      if (data.type === "connected") { setStreamConnected(true); return; }
      if (data.type === "ping") return;

      const keys = data.keys ?? [];
      if (data.type === "keydown") {
        setActiveKeys((prev) => new Set([...prev, ...keys]));
        keys.forEach((k) =>
          document.dispatchEvent(new KeyboardEvent("keydown", {
            key: toBrowserKey(k), code: toBrowserCode(k), bubbles: true, cancelable: true,
          }))
        );
      } else if (data.type === "keyup") {
        setActiveKeys((prev) => { const n = new Set(prev); keys.forEach((k) => n.delete(k)); return n; });
        keys.forEach((k) =>
          document.dispatchEvent(new KeyboardEvent("keyup", {
            key: toBrowserKey(k), code: toBrowserCode(k), bubbles: true, cancelable: true,
          }))
        );
      }
    };

    source.onerror = () => setStreamConnected(false);

    return () => {
      source.close();
      sseRef.current = null;
    };
  }, [kbStatus.enabled]);

  function updateRow(idx: number, updated: MappingRow) {
    setRows((prev) => prev.map((r, i) => (i === idx ? updated : r)));
  }

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    const clean: MovementMapping[] = rows.map((r) => ({
      movement: r.movement,
      keys: parseKeys(r.keysText),
      mode: r.mode,
      confidenceMin: r.confidenceMin,
      enabled: r.enabled,
    }));
    try {
      const res = await fetch(api("/api/movement-mappings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mappings: clean }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string; mappings?: MovementMapping[] };
      if (!data.ok) { setSaveError(data.error ?? "Save failed"); return; }
      setRows((data.mappings ?? clean).map(toRow));
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle() {
    setToggling(true);
    try {
      const res = await fetch(api("/api/keyboard/toggle"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !kbStatus.enabled }),
      });
      const data = (await res.json()) as KeyboardStatus;
      setKbStatus(data);
    } catch {
      /* ignore */
    } finally {
      setToggling(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setLastSim(null);
    try {
      const res = await fetch(api("/api/keyboard/simulate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ random: true, durationMs: 800 }),
      });
      const data = (await res.json()) as { ok: boolean; movement?: string; error?: string };
      if (data.ok && data.movement) {
        setLastSim(data.movement);
        setTimeout(() => setLastSim(null), 2000);
      } else {
        setLastSim(data.error ?? "failed");
        setTimeout(() => setLastSim(null), 3000);
      }
    } catch {
      setLastSim("error");
      setTimeout(() => setLastSim(null), 3000);
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col p-6">
      <PageHeader
        title="Game Control Mapping"
        description="Map EMG movements to keyboard keys for game or app control"
        actions={
          <>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onClick={handleTest}
                disabled={testing || !kbStatus.enabled}
                className="gap-1.5"
                title={!kbStatus.enabled ? "Enable Output first" : "Simulate a random enabled movement"}
              >
                <Play className="h-3.5 w-3.5" />
                {testing ? "…" : "Test"}
              </Button>
              {lastSim && (
                <span className="text-xs text-muted-foreground animate-pulse whitespace-nowrap">
                  → {lastSim}
                </span>
              )}
            </div>
            <Button
              size="sm"
              variant={kbStatus.enabled ? "default" : "outline"}
              onClick={handleToggle}
              disabled={toggling}
              className="gap-1.5"
            >
              <Keyboard className="h-3.5 w-3.5" />
              {kbStatus.enabled ? "Output ON" : "Output OFF"}
            </Button>
            <Button size="sm" disabled={!hasDirty || hasValidationError || saving} onClick={handleSave}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </>
        }
      />

      <div className="flex gap-4 mb-6">
        <Card className="flex-1">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5" />
              Live Detection
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-semibold">{movement}</span>
              <span className="text-sm text-muted-foreground">{(confidence * 100).toFixed(0)}%</span>
            </div>
          </CardContent>
        </Card>

        <Card className="flex-1">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <Gamepad2 className="h-3.5 w-3.5" />
              Active Keys
              {kbStatus.enabled && (
                <span className={`ml-auto text-[10px] ${streamConnected ? "text-green-500" : "text-muted-foreground"}`}>
                  {streamConnected ? "● live" : "○ connecting"}
                </span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 min-h-[44px]">
            {activeKeys.size > 0 ? (
              <div className="flex gap-1.5 flex-wrap">
                {[...activeKeys].map((k) => (
                  <Badge key={k} className="font-mono text-sm px-3 py-1">
                    {k}
                  </Badge>
                ))}
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">
                {kbStatus.enabled ? "No key held" : "Output disabled"}
              </span>
            )}
          </CardContent>
        </Card>
      </div>

      {classes.length > 0 && probabilities.length > 0 && (
        <Card className="mb-6">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Live Movement Probabilities
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 space-y-2">
            {classes
              .map((cls, i) => ({ cls, prob: probabilities[i] ?? 0 }))
              .sort((a, b) => b.prob - a.prob)
              .map(({ cls, prob }) => {
                const pct = Math.round(prob * 100);
                const isWinner = cls === movement;
                return (
                  <div key={cls} className="flex items-center gap-3">
                    <span
                      className={`text-xs w-36 truncate shrink-0 ${isWinner ? "font-semibold text-foreground" : "text-muted-foreground"}`}
                    >
                      {cls}
                    </span>
                    <div className="flex-1 h-4 rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-150 ${isWinner ? "bg-green-500" : "bg-primary/40"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className={`text-xs w-9 text-right tabular-nums shrink-0 ${isWinner ? "font-semibold text-green-500" : "text-muted-foreground"}`}>
                      {pct}%
                    </span>
                  </div>
                );
              })}
          </CardContent>
        </Card>
      )}

      {!kbStatus.enabled && (
        <Alert className="mb-4">
          <AlertDescription className="text-xs">
            Toggle <strong>Output ON</strong> to start sending key events.
            In Docker: keys fire in the browser window — open a browser game and keep focus here to test.
            For native OS keys (real games), run the host bridge:{" "}
            <code className="bg-muted px-1 rounded">node scripts/keyboard-bridge/index.mjs</code>
          </AlertDescription>
        </Alert>
      )}

      {saveError && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription className="text-xs">{saveError}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <p className="text-xs text-muted-foreground mb-3">
          Use the quick-pick buttons (↑↓←→ ^) or type key names —{" "}
          <code className="bg-muted px-1 rounded">up</code>,{" "}
          <code className="bg-muted px-1 rounded">down</code>,{" "}
          <code className="bg-muted px-1 rounded">left</code>,{" "}
          <code className="bg-muted px-1 rounded">right</code>,{" "}
          <code className="bg-muted px-1 rounded">ctrl</code>,{" "}
          <code className="bg-muted px-1 rounded">space</code>, etc.
          Combos: <code className="bg-muted px-1 rounded">ctrl, up</code>
        </p>
        {rows.map((row, idx) => (
          <MappingRowEditor
            key={row.movement}
            row={row}
            liveMovement={movement}
            onChange={(updated) => updateRow(idx, updated)}
          />
        ))}
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-8">Loading mappings…</p>
        )}
      </div>
    </div>
  );
}
