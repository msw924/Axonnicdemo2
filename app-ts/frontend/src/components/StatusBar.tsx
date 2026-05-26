import { useEffect, useState } from "react";
import { Activity, Brain, Radio } from "lucide-react";
import { api } from "@/lib/api";
import { useStatusPolling } from "@/hooks/useStatusPolling";

export function StatusBar() {
  const { status, movement, confidence, isConnected } = useStatusPolling(500);
  const [activeModel, setActiveModel] = useState<string>("---");

  useEffect(() => {
    fetch(api("/api/models/active"))
      .then((r) => r.json())
      .then((d) => {
        const name = d?.active?.name ?? d?.active?.artifact_dir ?? "Default";
        setActiveModel(name);
      })
      .catch(() => setActiveModel("---"));
  }, []);

  return (
    <div className="flex h-10 items-center gap-6 border-b border-border bg-card/50 px-4 text-xs">
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <Radio className="h-3.5 w-3.5" />
        <span className={isConnected ? "text-[hsl(var(--success))]" : ""}>{status}</span>
      </div>
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <Activity className="h-3.5 w-3.5" />
        <span>{movement}</span>
        {confidence > 0 && (
          <span className="text-muted-foreground/60">({(confidence * 100).toFixed(0)}%)</span>
        )}
      </div>
      <div className="flex items-center gap-1.5 text-muted-foreground ml-auto">
        <Brain className="h-3.5 w-3.5" />
        <span>{activeModel}</span>
      </div>
    </div>
  );
}
