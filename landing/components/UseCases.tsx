"use client";

import { Accessibility, Hand, Cpu } from "lucide-react";
import { motion } from "framer-motion";

const CASES = [
  {
    Icon: Accessibility,
    headline: "Give back control",
    body: "For people with upper limb differences, ALS, or spinal injuries — EMG-based control requires no button presses, no rigid positioning. Intent is the only input.",
    accent: "#ED5A1F",
  },
  {
    Icon: Hand,
    headline: "Move naturally",
    body: "Translate forearm EMG into multi-DoF prosthetic commands. Individual finger-level control from a wearable sensor array — no surgery, no calibration lab.",
    accent: "#F47A45",
  },
  {
    Icon: Cpu,
    headline: "Beyond the keyboard",
    body: "Muscle signals as keyboard, mouse, and gamepad. The next interaction paradigm starts at the neuromuscular interface — not the desk.",
    accent: "#C9430F",
  },
] as const;

export function UseCases() {
  return (
    <section className="py-24 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-14 text-center"
        >
          <p className="mb-4 text-xs font-mono uppercase" style={{ color: "#ED5A1F", letterSpacing: "0.2em" }}>Applications</p>
          <h2 className="text-3xl text-foreground sm:text-4xl" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            Built for <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>real</em> human impact.
          </h2>
          <p className="mt-3 max-w-xl mx-auto text-muted-foreground">
            From clinical prosthetics to next-generation computing — the same platform,
            infinite configurations.
          </p>
        </motion.div>

        <div className="grid gap-6 sm:grid-cols-1 md:grid-cols-3">
          {CASES.map(({ Icon, headline, body, accent }, i) => (
            <motion.div
              key={headline}
              initial={{ opacity: 0, y: 32 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.55, delay: i * 0.12, ease: "easeOut" }}
              className="relative rounded-2xl border border-border bg-[#142552] p-8 group transition-all duration-300 hover:border-[rgba(237,90,31,0.4)] hover:shadow-[0_0_40px_rgba(237,90,31,0.14)]"
            >

              <div
                className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-xl"
                style={{ background: `${accent}18`, border: `1px solid ${accent}30` }}
              >
                <Icon className="h-6 w-6" style={{ color: accent }} />
              </div>
              <h3 className="mb-3 text-xl font-bold text-foreground">{headline}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{body}</p>

              <div
                className="mt-6 h-px w-12 rounded-full transition-all duration-300 group-hover:w-20"
                style={{ background: accent }}
              />
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
