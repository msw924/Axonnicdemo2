"use client";

import { ArrowRight, TrendingUp } from "lucide-react";
import { motion } from "framer-motion";

export function CTASection() {
  return (
    <section className="py-28 px-4 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-10 text-center"
        >
          <h2 className="text-3xl text-foreground sm:text-4xl lg:text-5xl" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 1.0 }}>
            The interface of the future<br />
            <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>is already part of you.</em>
          </h2>
          <p className="mt-5 max-w-xl mx-auto text-base text-muted-foreground leading-relaxed">
            Every computer interaction you have ever had was constrained by the hardware
            in front of you. Axonnic removes that constraint.
          </p>
        </motion.div>

        {/* Investor card */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.55, delay: 0.1, ease: "easeOut" }}
          className="rounded-2xl border border-border p-8 sm:p-10 flex flex-col gap-6"
          style={{ background: "linear-gradient(135deg, #142552 0%, rgba(237,90,31,0.06) 100%)" }}
        >
          <div
            className="flex h-11 w-11 items-center justify-center rounded-xl border"
            style={{ background: "rgba(237,90,31,0.1)", borderColor: "rgba(237,90,31,0.25)" }}
          >
            <TrendingUp className="h-5 w-5" style={{ color: "#ED5A1F" }} />
          </div>

          <div>
            <h3 className="text-xl text-foreground mb-3" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300 }}>
              Talk to the team
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed mb-5">
              We&apos;re building the infrastructure layer for bioelectric computing. If you&apos;re
              investing in consumer hardware, HCI, gaming peripherals, or next-generation input
              paradigms — we&apos;d like to talk, whether you&apos;re writing first checks or leading rounds.
            </p>
            <div className="flex flex-wrap gap-2 mb-6">
              {["Pre-seed stage", "Hardware + software platform", "Raising Q3 2026"].map((tag) => (
                <span
                  key={tag}
                  className="rounded-full px-3 py-1 text-xs font-mono"
                  style={{ border: "1px solid rgba(237,90,31,0.3)", background: "rgba(237,90,31,0.07)", color: "rgba(237,90,31,0.85)" }}
                >
                  {tag}
                </span>
              ))}
            </div>
            <a
              href="mailto:info@axonnic.com?subject=Investor Inquiry — Axonnic"
              className="inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base font-semibold min-h-[52px] hover:opacity-90 transition-opacity"
              style={{ background: "linear-gradient(135deg, #ED5A1F, #C9430F)", color: "#F2EAD6" }}
            >
              info@axonnic.com
              <ArrowRight className="h-4 w-4" />
            </a>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
