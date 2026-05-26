"use client";

import { Keyboard, MapPin, Code2, UserCheck, HeartPulse, TrendingUp, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";

const FEATURES = [
  {
    icon: Keyboard,
    title: "Replace the keyboard",
    body: "Small finger movements become keystrokes, commands, shortcuts, and gestures. No physical keys. No latency. No hardware in the way of your ideas.",
  },
  {
    icon: MapPin,
    title: "Use it anywhere",
    body: "No desk, no mouse, no screen required. Axonnic works in the field, on the move, in the operating room — wherever your arm goes, the interface goes.",
  },
  {
    icon: Code2,
    title: "Build anything",
    body: "An open platform for developers. Map any gesture to any action. Create controllers that don't exist yet. Test interaction paradigms at the speed of thought.",
  },
  {
    icon: UserCheck,
    title: "Tailored to your body",
    body: "Axonnic learns your specific muscle patterns. The more it knows you, the more precise it gets — personalised accuracy that off-the-shelf hardware can never match.",
  },
  {
    icon: HeartPulse,
    title: "Accessibility & prosthetics",
    body: "Give people control that rigid input devices deny them. Read intent directly from muscle signals — not button presses, not sensor positions.",
  },
  {
    icon: TrendingUp,
    title: "More electrodes, more power",
    body: "More electrode channels means finer spatial resolution — tracking individual fingers, joints, and micro-movements. The platform scales as the hardware scales.",
  },
  {
    icon: ShieldCheck,
    title: "Privacy by default",
    body: "On-device ONNX inference. No cloud dependency, no data transmission. Your muscle signals never leave your hardware — clinical-grade privacy without compromise.",
  },
] as const;

export function FeatureGrid() {
  return (
    <section id="features" className="py-24 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-14 text-center"
        >
          <h2 className="text-3xl text-foreground sm:text-4xl" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            One interface. <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>Infinite</em> applications.
          </h2>
          <p className="mt-3 max-w-xl mx-auto text-muted-foreground">
            When you can read the exact position of every finger in real time, almost
            every interaction with a machine becomes possible.
          </p>
        </motion.div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }, i) => (
            <motion.div
              key={title}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.5, delay: i * 0.07, ease: "easeOut" }}
              className="gradient-border group rounded-2xl border border-border bg-[#142552] p-6 transition-colors hover:border-transparent"
              style={{
                background: "linear-gradient(#142552, #142552) padding-box, linear-gradient(#142552, #142552) border-box",
              }}
            >
              <div
                className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/20 transition-transform group-hover:scale-110"
                style={{ background: "rgba(237, 90, 31, 0.08)" }}
              >
                <Icon className="h-5 w-5 text-primary" />
              </div>
              <h3 className="mb-2 font-semibold text-foreground">{title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{body}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
