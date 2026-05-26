"use client";

import { useEffect, useRef, useState } from "react";
import { generateSignal } from "@/lib/emg-signal";

const NUM_CHANNELS = 32;
const VISIBLE_CHANNELS = 8;
const HISTORY_SAMPLES = 250;

const CHANNEL_GROUPS = [
  { hue: 17,  label: "Flexors" },
  { hue: 35,  label: "Extensors" },
  { hue: 4,   label: "Deep" },
  { hue: 48,  label: "Lateral" },
];

export function EMGWaveformMini() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buffers = useRef<Float32Array[]>(
    Array.from({ length: NUM_CHANNELS }, () => new Float32Array(HISTORY_SAMPLES).fill(0))
  );
  const tRef = useRef(0);
  const rafRef = useRef<number>(0);
  const scanRef = useRef(0);
  const [isRecording, setIsRecording] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => setIsRecording((v) => !v), 3200);
    return () => clearInterval(interval);
  }, []);

  // Draw loop + IntersectionObserver in one effect — IO completely pauses RAF off-screen
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    function draw() {
      if (!ctx || !canvas) return;

      tRef.current += 1 / 60;
      for (let ch = 0; ch < NUM_CHANNELS; ch++) {
        const buf = buffers.current[ch];
        buf.copyWithin(0, 1);
        buf[HISTORY_SAMPLES - 1] = generateSignal(ch, tRef.current + ch * 0.37);
      }

      scanRef.current = (scanRef.current + 2) % canvas.width;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const channelHeight = canvas.height / VISIBLE_CHANNELS;

      for (let i = 0; i < VISIBLE_CHANNELS; i++) {
        const y0 = i * channelHeight + channelHeight / 2;
        const amplitude = channelHeight * 0.44;
        const group = CHANNEL_GROUPS[Math.floor(i / 2) % CHANNEL_GROUPS.length];

        ctx.beginPath();
        const buf = buffers.current[i];
        for (let x = 0; x < HISTORY_SAMPLES; x++) {
          const px = (x / (HISTORY_SAMPLES - 1)) * canvas.width;
          const py = y0 - buf[x] * amplitude;
          x === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.strokeStyle = `hsla(${group.hue}, 85%, 65%, 0.9)`;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = "rgba(237, 90, 31, 0.45)";
        ctx.font = "9px monospace";
        ctx.fillText(`CH${String(i + 1).padStart(2, "0")}`, 6, y0 - channelHeight / 2 + 12);

        if (i < VISIBLE_CHANNELS - 1) {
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

  // ResizeObserver stays separate — just syncs canvas pixel dimensions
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
    <div
      className="relative rounded-2xl overflow-hidden"
      style={{
        border: "1px solid rgba(237, 90, 31, 0.45)",
        boxShadow: "0 0 64px rgba(237, 90, 31, 0.2), 0 24px 60px rgba(0, 0, 0, 0.55)",
        background: "#07112A",
      }}
    >
      <div className="absolute top-0 left-0 right-0 h-px" style={{ background: "linear-gradient(90deg, transparent, #ED5A1F, transparent)" }} />

      <div
        className="flex items-center justify-between px-4 py-2.5"
        style={{ borderBottom: "1px solid rgba(237, 90, 31, 0.2)", background: "#0D1A3C" }}
      >
        <div className="flex items-center gap-2">
          <div className="h-2 w-2 rounded-full bg-green-400 animate-pulse" />
          <span className="text-xs font-mono" style={{ color: "#F2EAD6", opacity: 0.7 }}>LIVE · HD-sEMG</span>
        </div>
        <div className="flex items-center gap-3">
          {isRecording && (
            <span className="flex items-center gap-1.5 text-xs font-mono text-red-400">
              <span className="h-1.5 w-1.5 rounded-full bg-red-400 animate-pulse" />
              REC
            </span>
          )}
          <span className="text-xs font-mono" style={{ color: "#ED5A1F", opacity: 0.8 }}>2,048 Hz</span>
        </div>
      </div>

      <div ref={containerRef} className="relative" style={{ height: "280px" }}>
        <canvas
          ref={canvasRef}
          className="block"
          style={{ width: "100%", height: "280px" }}
          role="img"
          aria-label="Live 8-channel HD-sEMG waveform showing real-time muscle electrical activity"
        />
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-[#07112A] to-transparent" />
      </div>

      <div
        className="flex items-center gap-4 px-4 py-2.5"
        style={{ borderTop: "1px solid rgba(237, 90, 31, 0.2)", background: "#0D1A3C" }}
      >
        {CHANNEL_GROUPS.map((g) => (
          <div key={g.label} className="flex items-center gap-1.5">
            <div className="h-2 w-3 rounded-sm" style={{ backgroundColor: `hsla(${g.hue}, 85%, 65%, 0.8)` }} />
            <span className="text-[10px] font-mono" style={{ color: "#F2EAD6", opacity: 0.5 }}>{g.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
