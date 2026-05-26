import { useEffect, useState } from "react";
import { Sun } from "lucide-react";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/PageHeader";
import { useTheme } from "@/hooks/useTheme";

type AppConfig = {
  minSegmentSamples?: number;
  rejectShortSegment?: boolean;
  meacsPort?: number;
  webPort?: number;
};

export function SettingsPage() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const { theme, setTheme } = useTheme();

  useEffect(() => {
    fetch(api("/api/config"))
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => {});
  }, []);

  const items = config ? [
    { label: "MEACS Port", value: config.meacsPort ?? "---" },
    { label: "Web Port", value: config.webPort ?? "---" },
    { label: "Min Segment Samples", value: config.minSegmentSamples ?? "---" },
    { label: "Reject Short Segments", value: config.rejectShortSegment ? "Yes" : "No" },
  ] : [];

  return (
    <div className="flex flex-1 flex-col items-center">
      <div className="w-full max-w-xl flex flex-col gap-6">
        <PageHeader
          title="Settings"
          description="System configuration and preferences"
        />

        {/* Appearance */}
        <div>
          <h2 className="text-sm font-semibold mb-3">Appearance</h2>
          <div className="rounded-lg border border-border/50 bg-card overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3">
              <div>
                <span className="text-sm">Theme</span>
                <p className="text-xs text-muted-foreground mt-0.5">Light mode is enforced globally</p>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-border/50 bg-muted/30 p-1">
                <button
                  onClick={() => setTheme("light")}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    theme === "light"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  Light
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* System config */}
        <div>
          <h2 className="text-sm font-semibold mb-3">System</h2>
          {!config ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground">Loading...</div>
          ) : (
            <div className="rounded-lg border border-border/50 bg-card overflow-hidden">
              {items.map((item, i) => (
                <div
                  key={item.label}
                  className={`flex items-center justify-between px-4 py-3 ${i < items.length - 1 ? "border-b border-border/30" : ""}`}
                >
                  <span className="text-sm text-muted-foreground">{item.label}</span>
                  <span className="text-sm font-mono tabular-nums">{String(item.value)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
