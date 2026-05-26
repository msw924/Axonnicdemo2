"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";

const METRICS = [
  { value: 20,   prefix: "< ",  suffix: "ms",  label: "LATENCY",    sub: "signal to action" },
  { value: 6,    prefix: "",    suffix: "+",    label: "GESTURES",   sub: "built-in · unlimited custom" },
  { value: 100,  prefix: "",    suffix: "+",    label: "CHANNELS",   sub: "electrode inputs" },
  { value: 360,  prefix: "",    suffix: "°",    label: "COVERAGE",   sub: "forearm surface" },
  { value: 10,   prefix: "$",   suffix: "B+",   label: "MARKET",     sub: "wearable input by 2030" },
] as const;

function useCountUp(target: number, active: boolean, duration = 1400) {
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    if (!active) return;
    const start = performance.now();
    const id = requestAnimationFrame(function tick(now) {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setCurrent(parseFloat((eased * target).toFixed(target < 10 ? 1 : 0)));
      if (progress < 1) requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [target, active, duration]);
  return current;
}

function MetricItem({
  value, prefix, suffix, label, sub, active,
}: {
  value: number; prefix: string; suffix: string; label: string; sub: string; active: boolean;
}) {
  const count = useCountUp(value, active);
  const display = value < 10 ? count.toFixed(1) : count.toLocaleString();
  return (
    <div className="flex flex-col items-center gap-2 text-center px-4 py-6 relative">
      <span className="text-4xl sm:text-5xl lg:text-6xl tabular-nums text-foreground" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em" }}>
        {prefix}{display}{suffix}
      </span>
      <span className="text-[11px] font-mono tracking-widest text-primary/80 uppercase">{label}</span>
      <span className="text-xs text-muted-foreground">{sub}</span>
    </div>
  );
}

export function MetricsBar() {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setActive(true); },
      { threshold: 0.3 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section ref={ref} className="py-16 px-4 sm:px-6 bg-[#07112A] border-y border-border">
      <div className="mx-auto max-w-6xl">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-0 divide-x divide-[rgba(242,234,214,0.14)]">
          {METRICS.map((m, i) => (
            <motion.div
              key={m.label}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.5, delay: i * 0.08, ease: "easeOut" }}
              className={i === 4 ? "col-span-2 sm:col-span-3 lg:col-span-1 border-t lg:border-t-0 border-border" : ""}
            >
              <MetricItem {...m} active={active} />
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
