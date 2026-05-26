"use client";

import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { AxonnicMark } from "@/components/AxonnicMark";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.axonnic.com";

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const links = [
    { href: "#features", label: "Features" },
    { href: "#how-it-works", label: "How it works" },
    { href: "mailto:info@axonnic.com", label: "Investors" },
  ];

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        scrolled
          ? "border-b border-[rgba(242,234,214,0.12)] bg-[#0D1A3C]/90 backdrop-blur-xl shadow-lg shadow-black/20"
          : "bg-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        {/* Logo */}
        <div className="flex items-center gap-2.5">
          <AxonnicMark size={28} color="#ED5A1F" strokeWidth={7} />
          <span
            className="text-lg text-foreground"
            style={{ fontFamily: "var(--font-fraunces), serif", fontStyle: "italic", fontWeight: 300, letterSpacing: "-0.01em" }}
          >
            axonnic
          </span>
        </div>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-6">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              {l.label}
            </a>
          ))}
          <a
            href="#waitlist"
            className="inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-sm font-medium hover:opacity-90 transition-opacity"
            style={{ background: "#ED5A1F", color: "#0D1A3C" }}
          >
            Get Access
          </a>
        </nav>

        {/* Mobile hamburger */}
        <button
          className="md:hidden flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground transition-colors"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Toggle menu"
        >
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile drawer */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="md:hidden border-t border-[rgba(242,234,214,0.10)] bg-[#0D1A3C]/95 backdrop-blur-xl px-4 pb-6 pt-4 flex flex-col gap-1"
          >
            {links.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setMenuOpen(false)}
                className="block w-full rounded-lg px-4 py-3 text-base text-muted-foreground hover:bg-[#142552] hover:text-foreground transition-colors"
              >
                {l.label}
              </a>
            ))}
            <a
              href="#waitlist"
              onClick={() => setMenuOpen(false)}
              className="mt-2 flex w-full items-center justify-center rounded-full px-5 py-3 text-base font-medium hover:opacity-90 transition-opacity min-h-[48px]"
              style={{ background: "#ED5A1F", color: "#0D1A3C" }}
            >
              Get Access
            </a>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
