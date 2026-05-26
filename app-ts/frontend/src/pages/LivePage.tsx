import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type StatusPayload = {
  movement?: string;
  confidence?: number;
  status?: string;
};

type ArtifactRow = {
  id: string;
  dir: string;
  hasOnnx: boolean;
  hasMeta: boolean;
  meta: {
    best_model?: string;
    feature_set?: string;
    classes?: string[];
    trained_on_all_data?: boolean;
  } | null;
};

type ModelsPayload = {
  artifacts: ArtifactRow[];
  active: {
    artifact_dir?: string;
    onnx_path?: string;
    meta_path?: string;
    activated_at?: string;
  } | null;
};

export function LivePage() {
  const [movement, setMovement] = useState<string>("—");
  const [confidence, setConfidence] = useState<string>("—");
  const [statusText, setStatusText] = useState<string>("—");
  const [artifacts, setArtifacts] = useState<ArtifactRow[]>([]);
  const [activeInfo, setActiveInfo] = useState<ModelsPayload["active"]>(null);
  const [selectedDir, setSelectedDir] = useState<string>("");
  const [modelMsg, setModelMsg] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const loadModels = useCallback(() => {
    fetch(api("/api/models"))
      .then((r) => r.json())
      .then((d: ModelsPayload) => {
        setArtifacts(Array.isArray(d.artifacts) ? d.artifacts : []);
        setActiveInfo(d.active ?? null);
      })
      .catch(() => setModelMsg("Failed to load model list"));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      fetch(api("/api/status"))
        .then((r) => r.json())
        .then((d: StatusPayload) => {
          if (cancelled) return;
          setMovement(d.movement ?? "—");
          setConfidence(typeof d.confidence === "number" ? d.confidence.toFixed(2) : "—");
          setStatusText(d.status ?? "—");
        })
        .catch(() => {
          if (!cancelled) setStatusText("Waiting for server…");
        });
    };
    poll();
    const id = setInterval(poll, 300);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    loadModels();
  }, [loadModels]);

  const onValidate = () => {
    if (!selectedDir) {
      setModelMsg("Select an artifact first");
      return;
    }
    setBusy(true);
    setModelMsg("");
    fetch(api("/api/models/validate"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ artifactDir: selectedDir }),
    })
      .then((r) => r.json())
      .then((d: { ok?: boolean; error?: string }) => {
        setModelMsg(d.ok ? "Validate OK" : `Validate failed: ${d.error ?? "unknown"}`);
      })
      .catch(() => setModelMsg("Validate request failed"))
      .finally(() => setBusy(false));
  };

  const onActivate = () => {
    if (!selectedDir) {
      setModelMsg("Select an artifact first");
      return;
    }
    setBusy(true);
    setModelMsg("");
    fetch(api("/api/models/activate"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ artifactDir: selectedDir }),
    })
      .then((r) => r.json())
      .then((d: { ok?: boolean; error?: string }) => {
        if (d.ok) {
          setModelMsg("Activated. Live inference reloaded.");
          loadModels();
        } else {
          setModelMsg(`Activate failed: ${d.error ?? "unknown"}`);
        }
      })
      .catch(() => setModelMsg("Activate request failed"))
      .finally(() => setBusy(false));
  };

  const selectedMeta = artifacts.find((a) => a.dir === selectedDir)?.meta;

  return (
    <div className="flex flex-1 flex-col space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Live view</CardTitle>
          <CardDescription>Live inference from the MEACS stream</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Label className="min-w-[7rem]">Movement</Label>
            <Badge variant="secondary" className="text-base font-normal px-3 py-1">
              {movement}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Label className="min-w-[7rem]">Confidence</Label>
            <Badge variant="outline" className="text-base font-normal px-3 py-1">
              {confidence}
            </Badge>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            <Label className="min-w-[7rem] pt-0.5">Status</Label>
            <p className="text-sm text-muted-foreground">{statusText}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Model selection</CardTitle>
          <CardDescription>
            Choose a versioned ONNX bundle under models/artifacts (train + export from terminal). Validate
            then Activate to reload inference without restarting the server.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Active</Label>
            <p className="text-sm text-muted-foreground font-mono break-all">
              {activeInfo?.artifact_dir ?? "(default models/movement_model.onnx)"}
            </p>
            {activeInfo?.activated_at ? (
              <p className="text-xs text-muted-foreground">Activated: {activeInfo.activated_at}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="artifact-select">Artifact</Label>
            {artifacts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No bundles in models/artifacts/. Run{" "}
                <code className="text-xs bg-muted px-1 rounded">scripts/train_all_emg_models.py</code> from
                the project root.
              </p>
            ) : (
              <Select
                value={selectedDir || undefined}
                onValueChange={(v) => {
                  setSelectedDir(v);
                  setModelMsg("");
                }}
              >
                <SelectTrigger id="artifact-select" className="max-w-xl">
                  <SelectValue placeholder="Select trained artifact…" />
                </SelectTrigger>
                <SelectContent>
                  {artifacts.map((a) => (
                    <SelectItem key={a.id} value={a.dir}>
                      {a.id}
                      {!a.hasOnnx || !a.hasMeta ? " (incomplete)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          {selectedMeta ? (
            <div className="rounded-md border p-3 text-sm space-y-1">
              <p>
                <span className="text-muted-foreground">feature_set:</span>{" "}
                {selectedMeta.feature_set ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">best_model:</span>{" "}
                {selectedMeta.best_model ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">classes:</span>{" "}
                {(selectedMeta.classes ?? []).join(", ") || "—"}
              </p>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={loadModels}>
              Refresh list
            </Button>
            <Button type="button" variant="outline" disabled={busy || !selectedDir} onClick={onValidate}>
              Validate
            </Button>
            <Button type="button" disabled={busy || !selectedDir} onClick={onActivate}>
              Activate
            </Button>
          </div>
          {modelMsg ? <p className="text-sm text-muted-foreground">{modelMsg}</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}
