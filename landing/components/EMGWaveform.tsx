"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { generateSignal } from "@/lib/emg-signal";

const NUM_CHANNELS = 32;
const VISIBLE_CHANNELS = 10;
const SAMPLE_RATE = 60;
const HISTORY_SAMPLES = 300;

const CHANNEL_GROUPS = [
  { hue: 17,  saturation: 85, label: "Flexors" },
  { hue: 35,  saturation: 80, label: "Extensors" },
  { hue: 4,   saturation: 80, label: "Deep" },
  { hue: 48,  saturation: 75, label: "Lateral" },
];

export function EMGWaveform() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buffers = useRef<Float32Array[]>(
    Array.from({ length: NUM_CHANNELS }, () => new Float32Array(HISTORY_SAMPLES).fill(0))
  );
  const tRef = useRef(0);
  const rafRef = useRef<number>(0);
  const scanRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Draw loop + IntersectionObserver — IO completely pauses RAF off-screen
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    function draw() {
      if (!ctx || !canvas) return;

      tRef.current += 1 / SAMPLE_RATE;
      for (let ch = 0; ch < NUM_CHANNELS; ch++) {
        const buf = buffers.current[ch];
        buf.copyWithin(0, 1);
        buf[HISTORY_SAMPLES - 1] = generateSignal(ch, tRef.current + ch * 0.37);
      }

      scanRef.current = (scanRef.current + 2) % canvas.width;

      const scrollTop = containerRef.current?.scrollTop ?? 0;
      const channelHeight = canvas.height / VISIBLE_CHANNELS;
      const firstCh = Math.floor(scrollTop / channelHeight);
      const visStart = Math.max(0, firstCh);
      const visEnd = Math.min(NUM_CHANNELS, visStart + VISIBLE_CHANNELS + 1);

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (let i = visStart; i < visEnd; i++) {
        const y0 = (i - visStart) * channelHeight + channelHeight / 2;
        const amplitude = channelHeight * 0.44;
        const group = CHANNEL_GROUPS[Math.floor(i / 2) % CHANNEL_GROUPS.length];

        ctx.beginPath();
        const buf = buffers.current[i];
        for (let x = 0; x < HISTORY_SAMPLES; x++) {
          const px = (x / (HISTORY_SAMPLES - 1)) * canvas.width;
          const py = y0 - buf[x] * amplitude;
          x === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.strokeStyle = `hsla(${group.hue}, ${group.saturation}%, 65%, 0.9)`;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = "rgba(237, 90, 31, 0.45)";
        ctx.font = "10px monospace";
        ctx.fillText(`CH${String(i + 1).padStart(2, "0")}`, 6, y0 - channelHeight / 2 + 14);

        if (i < visEnd - 1) {
          ctx.strokeStyle = "rgba(237, 90, 31, 0.1)";
          ctx.lineWidth = 0.5;
          ctx.beginPath();
          ctx.moveTo(0, y0 + channelHeight / 2);
          ctx.lineTo(canvas.width, y0 + channelHeight / 2);
          ctx.stroke();
        }
      }

      const grad = ctx.createLinearGradient(scanRef.current - 24, 0, scanRef.current + 2, 0);
      grad.addColorStop(0, "rgba(237, 90, 31, 0)");
      grad.addColorStop(0.6, "rgba(237, 90, 31, 0.07)");
      grad.addColorStop(1, "rgba(237, 90, 31, 0.38)");
      ctx.fillStyle = grad;
      ctx.fillRect(scanRef.current - 24, 0, 26, canvas.height);

      rafRef.current = requestAnimationFrame(draw);
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          rafRef.current = requestAnimationFrame(draw);
        } else {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
      },
      { threshold: 0.1 }
    );
    io.observe(canvas);
    rafRef.current = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafRef.current);
      io.disconnect();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ro = new ResizeObserver(() => {
      canvas.width = container.clientWidth;
      canvas.height = container.clientHeight;
    });
    ro.observe(container);
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    return () => ro.disconnect();
  }, []);

  return (
    <section className="py-24 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-10 text-center"
        >
          <h2 className="text-3xl text-foreground sm:text-4xl" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            What Axonnic <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>sees</em>
          </h2>
          <p className="mt-3 max-w-xl mx-auto text-muted-foreground">
            Every time a muscle fires it sends an electrical signal. Axonnic reads
            dozens simultaneously — building a precise, real-time picture of exactly
            what your hand is doing.
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, delay: 0.15, ease: "easeOut" }}
          className="relative rounded-2xl overflow-hidden"
          style={{
            border: "1px solid rgba(237, 90, 31, 0.45)",
            boxShadow: "0 0 64px rgba(237, 90, 31, 0.18), 0 24px 60px rgba(0, 0, 0, 0.5)",
            background: "#07112A",
          }}
        >
          <div className="absolute top-0 left-0 right-0 h-px z-10" style={{ background: "linear-gradient(90deg, transparent, #ED5A1F, transparent)" }} />

          <div
            className="flex items-center justify-between px-4 py-2.5"
            style={{ borderBottom: "1px solid rgba(237, 90, 31, 0.2)", background: "#0D1A3C" }}
          >
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-green-400 animate-pulse" />
              <span className="text-xs font-mono" style={{ color: "#F2EAD6", opacity: 0.7 }}>LIVE · Muscle signals · 32-channel HD-sEMG</span>
            </div>
            <span className="text-xs font-mono" style={{ color: "#ED5A1F", opacity: 0.8 }}>2,048 Hz</span>
          </div>

          <div ref={containerRef} className="relative overflow-y-auto" style={{ height: "380px" }}>
            <canvas
              ref={canvasRef}
              className="block"
              style={{ width: "100%", height: "380px" }}
              role="img"
              aria-label="Live 32-channel HD-sEMG waveform showing Flexor, Extensor, Deep, and Lateral muscle group activity in real time"
            />
          </div>

          <div className="pointer-events-none absolute bottom-10 left-0 right-0 h-12 bg-gradient-to-t from-[#07112A] to-transparent" />

          <div
            className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3"
            style={{ borderTop: "1px solid rgba(237, 90, 31, 0.2)", background: "#0D1A3C" }}
          >
            {CHANNEL_GROUPS.map((g) => (
              <div key={g.label} className="flex items-center gap-1.5">
                <div className="h-2 w-3 rounded-sm" style={{ backgroundColor: `hsla(${g.hue}, ${g.saturation}%, 65%, 0.8)` }} />
                <span className="text-[10px] font-mono" style={{ color: "#F2EAD6", opacity: 0.5 }}>{g.label}</span>
              </div>
            ))}
          </div>
        </motion.div>

        <p className="mt-4 text-center text-xs text-muted-foreground">
          Illustrative signal. Real data streams from a wearable electrode array on your forearm.
        </p>
      </div>
    </section>
  );
}
