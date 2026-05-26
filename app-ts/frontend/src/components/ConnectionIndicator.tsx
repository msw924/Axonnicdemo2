import { cn } from "@/lib/utils";

type ConnectionIndicatorProps = {
  status: string;
  collapsed?: boolean;
};

export function ConnectionIndicator({ status, collapsed = false }: ConnectionIndicatorProps) {
  const isConnected = status.toLowerCase().includes("connected");
  const isListening = status.toLowerCase().includes("listening");
  const variant = isConnected ? "connected" : isListening ? "listening" : "disconnected";

  const dotClass = cn(
    "h-2 w-2 shrink-0 rounded-full",
    variant === "connected" && "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.6)]",
    variant === "listening" && "bg-amber-400 animate-pulse",
    variant === "disconnected" && "bg-red-400"
  );

  if (collapsed) {
    return (
      <div className="flex justify-center">
        <span className={dotClass} />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className={dotClass} />
      <span className="text-xs text-sidebar-foreground/70 truncate">{status}</span>
    </div>
  );
}
