"use client";

import { useEffect } from "react";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import { Mail, ArrowRight } from "lucide-react";
import Link from "next/link";
import { EMGWaveformMini } from "@/components/EMGWaveformMini";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.axonnic.com";

const wordLines = [
  { words: ["Your", "muscles"], white: true },
  { words: ["are", "already"], white: true },
  { words: ["digital."], white: false },
];

export function Hero() {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    console.log(
      "%c Claude can't build this. 🦾",
      "color: #ED5A1F; font-weight: bold; font-size: 14px; font-family: monospace; letter-spacing: 0.05em;"
    );
  }, []);

  const container: Variants = {
    hidden: {},
    visible: {
      transition: prefersReducedMotion
        ? {}
        : { staggerChildren: 0.08, delayChildren: 0.3 },
    },
  };

  const wordVariant: Variants = prefersReducedMotion
    ? { hidden: { opacity: 1, y: 0 }, visible: { opacity: 1, y: 0 } }
    : { hidden: { opacity: 0, y: 32 }, visible: { opacity: 1, y: 0 } };

  const fadeIn = (delay: number) => ({
    initial: prefersReducedMotion ? {} : { opacity: 0, y: 20 },
    animate: { opacity: 1, y: 0 },
    transition: prefersReducedMotion ? { duration: 0 } : { duration: 0.6, delay },
  });

  return (
    <section className="relative min-h-dvh flex flex-col overflow-hidden pt-16">
      {/* Animated background */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="big-circle" />
        <div className="big-circle" />
        <div className="big-circle" />
        <div className="big-circle" />
        <div className="big-circle" />
      </div>

      <svg className="absolute" width="0" height="0" aria-hidden="true">
        <defs>
          <filter id="lava-goo">
            <feGaussianBlur in="SourceGraphic" stdDeviation="10" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
              result="goo"
            />
          </filter>
        </defs>
      </svg>

      {/* 10 lava circles (was 15) — same visual density, 33% less paint work */}
      <div className="lava-layer pointer-events-none absolute inset-0 overflow-hidden">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="lava-circle" />
        ))}
      </div>

      {/* Main content */}
      <div className="relative z-10 flex flex-1 items-center px-4 sm:px-6 py-16 sm:py-20">
        <div className="mx-auto w-full max-w-6xl">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] xl:grid-cols-[1fr_480px] gap-12 lg:gap-16 items-center">

            {/* Left: copy */}
            <div>
              {/* Eyebrow badge */}
              <motion.div
                {...fadeIn(0.1)}
                className="mb-6 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm"
                style={{ borderColor: "rgba(237,90,31,0.35)", background: "rgba(237,90,31,0.1)", color: "#F47A45" }}
              >
                <span className="h-1.5 w-1.5 rounded-full animate-pulse" style={{ background: "#ED5A1F" }} />
                Bioelectric Computing
              </motion.div>

              {/* Animated headline — aria-label gives screen readers the full sentence */}
              <motion.h1
                variants={container}
                initial="hidden"
                animate="visible"
                aria-label="Your muscles are already digital."
                className="text-5xl sm:text-6xl lg:text-7xl xl:text-8xl leading-[0.96]"
                style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.03em" }}
              >
                {wordLines.map((line, li) => (
                  <span key={li} className="block" aria-hidden="true">
                    {line.words.map((word, wi) => (
                      <motion.span
                        key={wi}
                        variants={wordVariant}
                        className={`inline-block mr-[0.25em] last:mr-0 ${
                          line.white ? "text-foreground" : "gradient-text"
                        }`}
                        style={!line.white ? { fontStyle: "italic" } : undefined}
                      >
                        {word}
                      </motion.span>
                    ))}
                  </span>
                ))}
              </motion.h1>

              {/* Sub-headline */}
              <motion.p
                {...fadeIn(0.7)}
                className="mt-6 max-w-lg text-base sm:text-lg text-muted-foreground leading-relaxed"
              >
                Axonnic reads the electrical signals your muscles already produce and
                classifies your exact hand position in under 20ms — on-device, no cloud.
                Turn your forearm into a keyboard, game controller, or prosthetic command
                interface.
              </motion.p>

              {/* CTAs */}
              <motion.div
                {...fadeIn(0.85)}
                className="mt-8 flex flex-col sm:flex-row gap-3 sm:items-center"
              >
                <a
                  href="#waitlist"
                  className="inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-base font-semibold text-white min-h-[52px] transition-opacity hover:opacity-90"
                  style={{ background: "#ED5A1F", color: "#0D1A3C" }}
                >
                  <Mail className="h-4 w-4" />
                  Get Early Access
                </a>
                <a
                  href="mailto:info@axonnic.com"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-white/15 bg-white/5 px-7 py-3.5 text-base font-medium text-foreground min-h-[52px] hover:border-white/30 hover:bg-white/8 transition-all"
                >
                  Investor Inquiry
                  <ArrowRight className="h-4 w-4" />
                </a>
              </motion.div>

              {/* Inline stats strip */}
              <motion.div
                {...fadeIn(1.0)}
                className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground font-mono"
              >
                {["< 20ms latency", "6+ gestures", "32–100+ channels"].map((s, i) => (
                  <span key={i} className="flex items-center gap-1.5">
                    <span className="h-1 w-1 rounded-full bg-primary/60" />
                    {s}
                  </span>
                ))}
              </motion.div>
            </div>

            {/* Right: live EMG preview — desktop only */}
            <motion.div
              initial={prefersReducedMotion ? {} : { opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.7, delay: 0.5, ease: "easeOut" }}
              className="hidden lg:block w-full"
            >
              <EMGWaveformMini />
            </motion.div>
          </div>
        </div>
      </div>

      {/* Scroll indicator */}
      <div className="relative z-10 flex justify-center pb-8">
        <motion.div
          initial={prefersReducedMotion ? {} : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={prefersReducedMotion ? { duration: 0 } : { delay: 1.5, duration: 0.6 }}
          className="flex flex-col items-center gap-1.5 text-muted-foreground animate-bounce"
        >
          <span className="text-xs tracking-widest uppercase opacity-40">Scroll</span>
          <svg className="h-4 w-4 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </motion.div>
      </div>
    </section>
  );
}
