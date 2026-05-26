"use client";

import { motion } from "framer-motion";

const TEAM = [
  {
    initials: "MW",
    name: "Max Williams",
    title: "CEO & Co-Founder",
    credential: "MBiol Signal Processing, Oxford",
    detail: "Hardware company experience · Skyscanner ecosystem",
  },
  {
    initials: "AP",
    name: "Arsh Patankar",
    title: "CTO & Co-Founder",
    credential: "Oxford Medic · AI & Neuroscience Researcher",
    detail: "Published papers in neuroscience and neurosurgery · Fullstack developer",
  },
];

const ADVISORS = [
  "Voxblock & Skyscanner Founders",
  "Oxford · Harvard · UC Berkeley Researchers",
  "Top Neurosurgeons",
  "Top-3 EMEA Overwatch Pro Gamer",
];

export function TeamSection() {
  return (
    <section className="py-24 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-12"
        >
          <p className="mb-4 text-xs font-mono uppercase" style={{ color: "#ED5A1F", letterSpacing: "0.2em" }}>The Team</p>
          <h2 className="text-3xl sm:text-4xl text-foreground" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            Science meets <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>tech.</em>
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-10">
          {TEAM.map(({ initials, name, title, credential, detail }, i) => (
            <motion.div
              key={name}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.5, delay: i * 0.1, ease: "easeOut" }}
              className="rounded-2xl border border-border bg-[#142552] p-8 flex gap-5 items-start"
            >
              {/* Initials circle */}
              <div
                className="shrink-0 flex h-14 w-14 items-center justify-center rounded-full text-sm font-bold"
                style={{ background: "rgba(237,90,31,0.12)", border: "1px solid rgba(237,90,31,0.35)", color: "#ED5A1F", letterSpacing: "0.05em" }}
              >
                {initials}
              </div>

              <div className="min-w-0">
                <p className="text-lg text-foreground" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300 }}>
                  {name}
                </p>
                <p className="text-xs font-mono mt-0.5 mb-3" style={{ color: "#ED5A1F" }}>{title}</p>
                <p className="text-sm text-muted-foreground leading-relaxed">{credential}</p>
                <p className="text-xs text-muted-foreground/60 mt-1 leading-relaxed">{detail}</p>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Advisors strip */}
        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="flex flex-wrap items-center gap-3"
        >
          <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(242,234,214,0.35)" }}>Advisors</span>
          {ADVISORS.map((advisor) => (
            <span
              key={advisor}
              className="rounded-full px-4 py-1.5 text-xs font-mono"
              style={{ border: "1px solid rgba(242,234,214,0.12)", background: "rgba(242,234,214,0.04)", color: "rgba(242,234,214,0.55)" }}
            >
              {advisor}
            </span>
          ))}
        </motion.div>
      </div>
    </section>
  );
}
