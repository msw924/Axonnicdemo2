"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle, AlertCircle, Loader2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

const FORMSPREE_URL = process.env.NEXT_PUBLIC_FORMSPREE_URL ?? "";

type Status = "idle" | "loading" | "success" | "error";

export function WaitlistSection() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>("idle");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || status === "loading") return;

    if (!FORMSPREE_URL) {
      // Dev fallback — open mailto if Formspree isn't configured
      window.location.href = `mailto:info@axonnic.com?subject=Waitlist: ${encodeURIComponent(email)}&body=Please add me to the Axonnic waitlist.%0A%0AEmail: ${encodeURIComponent(email)}`;
      setStatus("success");
      return;
    }

    setStatus("loading");
    try {
      const data = new FormData();
      data.append("email", email);
      const res = await fetch(FORMSPREE_URL, {
        method: "POST",
        body: data,
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        setStatus("success");
      } else {
        setStatus("error");
      }
    } catch {
      setStatus("error");
    }
  }

  return (
    <section id="waitlist" className="py-28 px-4 sm:px-6 bg-[#07112A]">
      <div className="mx-auto max-w-xl text-center">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        >
          <p className="mb-4 text-xs font-mono uppercase" style={{ color: "#ED5A1F", letterSpacing: "0.2em" }}>Early Access</p>
          <h2 className="text-4xl sm:text-5xl text-foreground mb-5" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, fontStyle: "italic", letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            Be first.
          </h2>
          <p className="text-base text-muted-foreground leading-relaxed mb-10">
            Join researchers, developers, and early builders shaping the next input paradigm.
          </p>

          <AnimatePresence mode="wait">
            {status === "success" ? (
              <motion.div
                key="success"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center gap-3 py-8"
              >
                <CheckCircle className="h-12 w-12" style={{ color: "#ED5A1F" }} />
                <p className="text-lg text-foreground" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300 }}>You&apos;re on the list.</p>
                <p className="text-sm text-muted-foreground">We&apos;ll reach out as soon as early access opens.</p>
              </motion.div>
            ) : (
              <motion.form
                key="form"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onSubmit={handleSubmit}
                className="flex flex-col sm:flex-row gap-3"
              >
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@yourcompany.com"
                  disabled={status === "loading"}
                  className="flex-1 rounded-full border border-border bg-[#142552] px-5 py-3.5 text-base text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary/60 focus:ring-1 focus:ring-primary/30 min-h-[52px] transition-colors disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={status === "loading"}
                  className="inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-semibold min-h-[52px] hover:opacity-90 transition-opacity shrink-0 disabled:opacity-60"
                  style={{ background: "#ED5A1F", color: "#0D1A3C" }}
                >
                  {status === "loading" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      Join Waitlist
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </motion.form>
            )}
          </AnimatePresence>

          {status === "error" && (
            <motion.p
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-3 flex items-center justify-center gap-1.5 text-sm text-red-400"
            >
              <AlertCircle className="h-4 w-4" />
              Something went wrong — email us directly at{" "}
              <a href="mailto:info@axonnic.com" className="underline hover:text-red-300 transition-colors">
                info@axonnic.com
              </a>
            </motion.p>
          )}

          {status === "idle" && (
            <div className="mt-5 flex flex-col items-center gap-3">
              <div className="flex flex-wrap justify-center gap-2">
                {["Hardware dev kit", "ONNX SDK", "Priority support"].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full px-3 py-1 text-[11px] font-mono"
                    style={{ border: "1px solid rgba(242,234,214,0.12)", background: "rgba(242,234,214,0.04)", color: "rgba(242,234,214,0.45)" }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <p className="text-xs text-muted-foreground/50">
                No spam. Early access invites and product updates only.
              </p>
            </div>
          )}
        </motion.div>
      </div>
    </section>
  );
}
