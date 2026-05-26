import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

type StatusPayload = {
  movement?: string;
  confidence?: number;
  status?: string;
  probabilities?: number[];
  classes?: string[];
};

type StatusPollingState = {
  status: string;
  movement: string;
  confidence: number;
  isConnected: boolean;
  probabilities: number[];
  classes: string[];
};

const DEFAULT_STATE: StatusPollingState = {
  status: "Waiting for server...",
  movement: "---",
  confidence: 0,
  isConnected: false,
  probabilities: [],
  classes: [],
};

function deriveConnected(status: string): boolean {
  const normalizedStatus = status.toLowerCase();
  if (normalizedStatus.includes("connected")) return true;
  if (normalizedStatus.includes("listening")) return false;
  if (normalizedStatus.includes("waiting")) return false;
  return false;
}

export function useStatusPolling(intervalMs = 500): StatusPollingState {
  const [state, setState] = useState<StatusPollingState>(DEFAULT_STATE);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const poll = () => {
      fetch(api("/api/status"))
        .then((response) => response.json() as Promise<StatusPayload>)
        .then((data) => {
          if (!mountedRef.current) return;
          const status = data.status ?? "Unknown";
          setState({
            status,
            movement: data.movement ?? "---",
            confidence: typeof data.confidence === "number" ? data.confidence : 0,
            isConnected: deriveConnected(status),
            probabilities: Array.isArray(data.probabilities) ? data.probabilities : [],
            classes: Array.isArray(data.classes) ? data.classes : [],
          });
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setState({
            status: "Waiting for server...",
            movement: "---",
            confidence: 0,
            isConnected: false,
            probabilities: [],
            classes: [],
          });
        });
    };

    poll();
    const timerId = window.setInterval(poll, Math.max(200, intervalMs));
    return () => {
      mountedRef.current = false;
      window.clearInterval(timerId);
    };
  }, [intervalMs]);

  return state;
}
