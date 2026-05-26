"use client";

import { useState } from "react";
import { Plus, Minus } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

const FAQS = [
  {
    q: "What hardware do I need?",
    a: "Axonnic pairs with our wearable forearm electrode sleeve — no gel, no surgical prep. Dev kits are shipping to early access partners. Join the waitlist to secure yours.",
  },
  {
    q: "When does it ship?",
    a: "We're onboarding our first cohort now. Waitlist members get priority hardware access and early SDK builds ahead of the general release.",
  },
  {
    q: "Is my muscle data private?",
    a: "Completely. All inference runs on-device using ONNX. Your signals never leave your hardware — no cloud dependency, no data transmission, clinical-grade privacy by default.",
  },
  {
    q: "Can I train custom gestures?",
    a: "Yes. The Axonnic training pipeline lets you define and train unlimited custom movements, personalised to your exact muscle anatomy. The more data you provide, the more accurate it gets.",
  },
  {
    q: "Why is gaming the starting point?",
    a: "Gaming demands the fastest, most expressive input of any consumer category. If it works for a top-ranked FPS player at 20ms, it works everywhere else. We start where the bar is highest, then expand.",
  },
];

export function FAQSection() {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <section className="py-24 px-4 sm:px-6 bg-[#07112A]">
      <div className="mx-auto max-w-3xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-12"
        >
          <p className="mb-4 text-xs font-mono uppercase" style={{ color: "#ED5A1F", letterSpacing: "0.2em" }}>FAQ</p>
          <h2 className="text-3xl sm:text-4xl text-foreground" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            Common <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>questions.</em>
          </h2>
        </motion.div>

        <div className="flex flex-col divide-y divide-border">
          {FAQS.map(({ q, a }, i) => (
            <motion.div
              key={q}
              initial={{ opacity: 0 }}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true, margin: "-40px" }}
              transition={{ duration: 0.4, delay: i * 0.06 }}
            >
              <button
                onClick={() => setOpen(open === i ? null : i)}
                className="w-full flex items-center justify-between gap-4 py-5 text-left group"
                aria-expanded={open === i}
              >
                <span className="text-base text-foreground group-hover:text-primary transition-colors leading-snug pr-2">
                  {q}
                </span>
                <span className="shrink-0 flex h-7 w-7 items-center justify-center rounded-full" style={{ border: "1px solid rgba(242,234,214,0.15)", background: "rgba(242,234,214,0.04)" }}>
                  {open === i
                    ? <Minus className="h-3.5 w-3.5" style={{ color: "#ED5A1F" }} />
                    : <Plus className="h-3.5 w-3.5 text-muted-foreground" />
                  }
                </span>
              </button>

              <AnimatePresence initial={false}>
                {open === i && (
                  <motion.div
                    key="answer"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25, ease: "easeInOut" }}
                    className="overflow-hidden"
                  >
                    <p className="pb-5 text-sm text-muted-foreground leading-relaxed">
                      {a}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
