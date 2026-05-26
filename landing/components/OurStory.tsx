"use client";

import { motion } from "framer-motion";

const NARRATIVE_PARAGRAPHS = [
  "For most of life on Earth, information was stored and transmitted biologically. DNA and RNA formed a base-4 system capable of preserving complexity across generations. Nervous systems emerged on top — a faster electrical layer capable of learning within a single lifetime.",
  "Humanity then externalised this process: computers, the internet, and now artificial intelligence. External computation is beginning to evolve faster than human interaction with it can keep pace.",
  "We still communicate with machines through interfaces designed decades ago. The bottleneck is no longer computation. It is the translation layer between biological intent and digital action. Axonnic is an intermediate step toward closing that gap — non-invasive, immediate, and grounded in the body's own electrical language.",
];

const CREDENTIAL_CHIPS = [
  "Oxford Medicine",
  "Oxford Signal Processing",
  "Published Research · Neuroscience & Neurosurgery",
  "Hardware · Embedded Systems",
];


export function OurStory() {
  return (
    <section className="pt-24 pb-0 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl">

        {/* Block 1: Header */}
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-14"
        >
          <p className="mb-4 text-xs font-mono uppercase" style={{ color: "#ED5A1F", letterSpacing: "0.2em" }}>
            Our Story
          </p>
          <h2
            className="text-3xl sm:text-5xl text-foreground mb-5"
            style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}
          >
            A mission older than <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>computing.</em>
          </h2>
          <p className="text-base text-muted-foreground leading-relaxed max-w-2xl">
            This is not about input devices. It is about where information systems go next — and why we believe the next inflection belongs to the neuromuscular interface.
          </p>
        </motion.div>

        {/* Block 2: Editorial narrative + pull quote */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, delay: 0.1, ease: "easeOut" }}
          className="grid grid-cols-1 lg:grid-cols-[5fr_3fr] gap-10 mb-16"
        >
          {/* Left: narrative prose */}
          <div className="flex flex-col gap-5">
            {NARRATIVE_PARAGRAPHS.map((para, i) => (
              <p key={i} className="text-base text-muted-foreground leading-relaxed">
                {para}
              </p>
            ))}
          </div>

          {/* Right: pull quote card */}
          <div className="rounded-2xl border border-border bg-[#142552] p-8 flex flex-col self-start">
            <div className="border-l-2 pl-5" style={{ borderColor: "#ED5A1F" }}>
              <p
                className="text-xl text-foreground leading-snug"
                style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, fontStyle: "italic" }}
              >
                "The bottleneck is no longer what computers can do — it's how slowly humans can tell them to do it."
              </p>
            </div>
            <p className="mt-6 text-sm text-muted-foreground leading-relaxed">
              That's what Axonnic fixes.
            </p>
          </div>
        </motion.div>

        {/* Block 3: Manifesto line */}
        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          className="py-10"
          style={{ borderTop: "1px solid rgba(242,234,214,0.14)", borderBottom: "1px solid rgba(242,234,214,0.14)" }}
        >
          <p
            className="text-2xl sm:text-3xl text-center max-w-3xl mx-auto"
            style={{
              fontFamily: "var(--font-fraunces), serif",
              fontWeight: 300,
              fontStyle: "italic",
              color: "rgba(242,234,214,0.8)",
              lineHeight: 1.3,
              letterSpacing: "-0.02em",
            }}
          >
            We are not waiting for neural implants. The body already speaks electrically. We just need to listen.
          </p>
        </motion.div>

        {/* Block 4: Affiliation badge strip */}
        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="flex flex-wrap items-center gap-3 mt-10 mb-0"
        >
          <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(242,234,214,0.35)" }}>
            Credentials
          </span>
          {CREDENTIAL_CHIPS.map((chip) => (
            <span
              key={chip}
              className="rounded-full px-4 py-1.5 text-xs font-mono"
              style={{
                border: "1px solid rgba(242,234,214,0.12)",
                background: "rgba(242,234,214,0.04)",
                color: "rgba(242,234,214,0.55)",
              }}
            >
              {chip}
            </span>
          ))}
        </motion.div>

      </div>
    </section>
  );
}
