"use client";

import { Zap, Wifi, Brain } from "lucide-react";
import { motion } from "framer-motion";

const STEPS = [
  {
    icon: Zap,
    number: "01",
    title: "Muscle fires",
    body: "Electrode array reads HD-sEMG across 32–100+ channels at the forearm surface. Every signal, every fibre.",
    accent: "#ED5A1F",
  },
  {
    icon: Wifi,
    number: "02",
    title: "Sensor streams",
    body: "A wearable sensor array streams raw muscle signals wirelessly to the Axonnic runtime — no cloud hop, no proprietary lock-in.",
    accent: "#F47A45",
  },
  {
    icon: Brain,
    number: "03",
    title: "AI predicts",
    body: "On-device ONNX inference classifies movement intent in under 20ms with personalised accuracy trained to your exact muscle patterns.",
    accent: "#C9430F",
  },
] as const;

export function ArchDiagram() {
  return (
    <section id="how-it-works" className="py-24 px-4 sm:px-6 bg-[#07112A]">
      <div className="mx-auto max-w-5xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-14 text-center"
        >
          <p className="mb-4 text-xs font-mono uppercase" style={{ color: "#ED5A1F", letterSpacing: "0.2em" }}>How it works</p>
          <h2 className="text-3xl text-foreground sm:text-4xl" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            Three steps. <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>Zero</em> middlemen.
          </h2>
          <p className="mt-3 max-w-xl mx-auto text-muted-foreground">
            A wearable array reads the signals your muscles already produce. On-device AI
            interprets them instantly. Your device responds — no cloud, no lag.
          </p>
        </motion.div>

        {/* Steps */}
        <div className="relative flex flex-col md:flex-row gap-0">
          {/* Connecting line — desktop only */}
          <div className="hidden md:block absolute top-10 left-[calc(16.67%+24px)] right-[calc(16.67%+24px)] h-px bg-gradient-to-r from-[#ED5A1F] via-[#F47A45] to-[#C9430F] opacity-30" />

          {STEPS.map(({ icon: Icon, number, title, body, accent }, i) => (
            <motion.div
              key={title}
              initial={{ opacity: 0, y: 32 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.55, delay: i * 0.15, ease: "easeOut" }}
              className="flex-1 flex flex-col md:items-center md:text-center px-6 py-8 relative"
            >
              {/* Vertical line — mobile only */}
              {i < STEPS.length - 1 && (
                <div
                  className="md:hidden absolute left-[2.75rem] top-20 bottom-0 w-px opacity-30"
                  style={{ background: `linear-gradient(to bottom, ${accent}, transparent)` }}
                />
              )}

              {/* Icon circle */}
              <div
                className="relative z-10 flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl mb-5"
                style={{ background: `${accent}18`, border: `1px solid ${accent}30` }}
              >
                <Icon className="h-6 w-6" style={{ color: accent }} />
                <span
                  className="absolute -top-2 -right-2 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full"
                  style={{ background: accent, color: "#0D1A3C" }}
                >
                  {number}
                </span>
              </div>

              <h3 className="text-xl font-bold text-foreground mb-2">{title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed max-w-xs">{body}</p>
            </motion.div>
          ))}
        </div>

        {/* Output panel */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, delay: 0.45, ease: "easeOut" }}
          className="mt-10 rounded-2xl border border-border bg-[#142552] p-6"
        >
          <p className="text-xs font-mono mb-4 uppercase" style={{ color: "#ED5A1F", letterSpacing: "0.2em" }}>Outputs</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {["Keyboard & typing", "Computer control", "Prosthetics", "Any application"].map((label) => (
              <div
                key={label}
                className="rounded-xl border border-border bg-[#07112A] px-4 py-3 text-sm font-medium text-foreground text-center hover:border-primary/30 transition-colors"
              >
                {label}
              </div>
            ))}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
