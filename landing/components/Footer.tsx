import Link from "next/link";
import { AxonnicMark } from "@/components/AxonnicMark";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.axonnic.com";

export function Footer() {
  return (
    <footer className="border-t border-border bg-[#0D1A3C] py-12 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-8">
          {/* Brand */}
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <AxonnicMark size={22} color="#ED5A1F" strokeWidth={8} />
              <span
                className="text-sm text-foreground"
                style={{ fontFamily: "var(--font-fraunces), serif", fontStyle: "italic", fontWeight: 300, letterSpacing: "-0.01em" }}
              >
                axonnic
              </span>
            </div>
            <p className="text-xs text-muted-foreground max-w-[200px] leading-relaxed">
              The bioelectric interface layer.
            </p>
          </div>

          {/* Links */}
          <div className="flex flex-col sm:flex-row gap-6 sm:gap-8 text-sm text-muted-foreground">
            <div className="flex flex-col gap-3">
              <span className="text-[10px] font-mono tracking-widest uppercase text-muted-foreground/50">Product</span>
              <Link href={APP_URL} className="hover:text-foreground transition-colors">App</Link>
              <a href="#features" className="hover:text-foreground transition-colors">Features</a>
              <a href="#how-it-works" className="hover:text-foreground transition-colors">How it works</a>
            </div>
            <div className="flex flex-col gap-3">
              <span className="text-[10px] font-mono tracking-widest uppercase text-muted-foreground/50">Company</span>
              <a href="mailto:info@axonnic.com" className="hover:text-foreground transition-colors">Contact</a>
              <a
                href="mailto:info@axonnic.com?subject=Investor Inquiry — Axonnic"
                className="hover:text-foreground transition-colors"
              >
                Investor Relations
              </a>
              <a
                href="mailto:info@axonnic.com?subject=Press Inquiry — Axonnic"
                className="hover:text-foreground transition-colors"
              >
                Press & Media
              </a>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-[rgba(242,234,214,0.10)] flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">© {new Date().getFullYear()} Axonnic. All rights reserved.</span>
          <span className="text-xs text-muted-foreground/40">Built on HD-sEMG · On-device AI · No cloud required</span>
        </div>
      </div>
    </footer>
  );
}
