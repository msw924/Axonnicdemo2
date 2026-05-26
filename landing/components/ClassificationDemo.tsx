"use client";

import { useEffect, useState } from "react";
import { Brain } from "lucide-react";
import { motion } from "framer-motion";

const MOVEMENTS = [
  "Fist",
  "Wrist Flexion",
  "Side Pinch",
  "3-Finger Flexion",
  "3-Finger Extension",
  "Wrist Extension",
] as const;

type Movement = (typeof MOVEMENTS)[number];

const PROFILES: Record<Movement, number[]> = {
  "Fist":               [0.91, 0.03, 0.02, 0.02, 0.01, 0.01],
  "Wrist Flexion":      [0.04, 0.88, 0.03, 0.03, 0.01, 0.01],
  "Side Pinch":         [0.02, 0.03, 0.87, 0.05, 0.02, 0.01],
  "3-Finger Flexion":   [0.02, 0.02, 0.04, 0.89, 0.02, 0.01],
  "3-Finger Extension": [0.01, 0.02, 0.02, 0.04, 0.88, 0.03],
  "Wrist Extension":    [0.01, 0.02, 0.02, 0.02, 0.04, 0.89],
};

const ICONS: Record<Movement, string> = {
  "Fist":               "M6 10V8a2 2 0 014 0m-4 2v4a1 1 0 001 1h2a1 1 0 001-1v-4M6 10H4a1 1 0 00-1 1v2a1 1 0 001 1h2",
  "Wrist Flexion":      "M12 3v6m0 0l-3 3m3-3l3 3m-3 6v-6",
  "Side Pinch":         "M7 11.5A4.5 4.5 0 0012 7m0 0a4.5 4.5 0 015 4.5M12 7v10",
  "3-Finger Flexion":   "M8 6h.01M12 6h.01M16 6h.01M8 10v6M12 10v6M16 10v6",
  "3-Finger Extension": "M8 18V6M12 18V6M16 18V6",
  "Wrist Extension":    "M12 21V15m0 0l-3-3m3 3l3-3m-3-9v6",
};

const LATENCIES = [17, 18, 19, 20, 21, 18, 17, 20, 19];

function addNoise(val: number): number {
  return Math.min(1, Math.max(0, val + (Math.random() - 0.5) * 0.04));
}

export function ClassificationDemo() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [confidences, setConfidences] = useState(PROFILES["Fist"]);
  const [latencyIdx, setLatencyIdx] = useState(0);

  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % MOVEMENTS.length);
    }, 2500);
    return () => clearInterval(id);
  }, [paused]);

  useEffect(() => {
    const target = PROFILES[MOVEMENTS[activeIdx]];
    setConfidences(target.map(addNoise));
    const id = setInterval(() => {
      setConfidences(target.map(addNoise));
      setLatencyIdx((i) => (i + 1) % LATENCIES.length);
    }, 150);
    return () => clearInterval(id);
  }, [activeIdx]);

  const active = MOVEMENTS[activeIdx];

  return (
    <section className="py-24 px-4 sm:px-6 bg-[#07112A]">
      <div className="mx-auto max-w-6xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-10 text-center"
        >
          <h2 className="text-3xl text-foreground sm:text-4xl" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            It <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>knows</em> what your hand is doing.
          </h2>
          <p className="mt-3 max-w-xl mx-auto text-muted-foreground">
            Axonnic identifies your exact hand position in under 20 milliseconds —
            faster than a keypress, more expressive than any button.
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, delay: 0.1, ease: "easeOut" }}
          className="rounded-2xl border border-border bg-[#142552] overflow-hidden shadow-xl"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onTouchStart={() => setPaused((p) => !p)}
        >
          {/* Status bar */}
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <div className="flex items-center gap-3">
              <Brain className="h-4 w-4 text-primary" />
              <span className="text-xs font-mono text-muted-foreground">INFERENCE ENGINE</span>
              <span className="flex items-center gap-1 text-xs font-mono text-green-400">
                <span className="h-1.5 w-1.5 rounded-full bg-green-400 animate-pulse" />
                ONLINE
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono text-muted-foreground">
                {LATENCIES[latencyIdx]}ms
              </span>
              <span className="text-xs text-muted-foreground">
                {paused ? "Paused" : "Live"}
              </span>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-0">
            {/* Left: active movement */}
            <div className="flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-border p-8 sm:p-10 gap-5">
              <div className="relative flex h-24 w-24 items-center justify-center rounded-2xl bg-primary/10 border border-primary/30">
                <svg
                  className="h-12 w-12 text-primary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d={ICONS[active]} />
                </svg>
                <span className="absolute -top-2 -right-2 flex h-4 w-4 items-center justify-center rounded-full bg-green-500">
                  <span className="h-2 w-2 rounded-full bg-green-400 animate-ping absolute" />
                  <span className="h-2 w-2 rounded-full bg-green-400" />
                </span>
              </div>
              <div className="text-center">
                <p className="text-xs font-mono text-muted-foreground mb-1 tracking-widest">PREDICTED CLASS</p>
                <p className="text-2xl sm:text-3xl font-bold text-foreground">{active}</p>
                <p className="text-sm font-mono text-primary mt-1.5">
                  {(confidences[activeIdx] * 100).toFixed(1)}% confidence
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <div className="h-1.5 w-1.5 rounded-full bg-green-400 animate-pulse" />
                <span className="font-mono">Window: 256 samples · {LATENCIES[latencyIdx]}ms</span>
              </div>
            </div>

            {/* Right: confidence bars */}
            <div className="p-6 sm:p-8 flex flex-col justify-center gap-3">
              <p className="text-xs font-mono text-muted-foreground mb-2 tracking-widest">CLASS PROBABILITIES</p>
              {MOVEMENTS.map((mv, i) => {
                const conf = confidences[i] ?? 0;
                const isActive = i === activeIdx;
                return (
                  <div key={mv} className="flex items-center gap-3">
                    <span
                      className="text-xs w-36 shrink-0 truncate font-medium"
                      style={{ color: isActive ? "#F47A45" : "#6E7791" }}
                    >
                      {mv}
                    </span>
                    <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: "rgba(242,234,214,0.08)" }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${conf * 100}%`,
                          transition: "width 300ms ease",
                          background: isActive
                            ? "linear-gradient(90deg, #ED5A1F, #F47A45)"
                            : "rgba(242,234,214,0.15)",
                        }}
                      />
                    </div>
                    <span className="text-xs font-mono w-10 text-right text-muted-foreground shrink-0">
                      {(conf * 100).toFixed(0)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </motion.div>

        <p className="mt-4 text-center text-xs text-muted-foreground">
          <span className="hidden sm:inline">Hover to pause · </span>
          <span className="sm:hidden">Tap to pause/resume · </span>
          Cycles automatically · Probabilities are illustrative
        </p>
      </div>
    </section>
  );
}
