"use client";

import { motion } from "framer-motion";
import { AxonnicMark } from "@/components/AxonnicMark";

const STATS = [
  { value: "$10B+", label: "Wearable input market by 2030" },
  { value: "$1B",   label: "Meta's CTRL-Labs acquisition — market validated" },
  { value: "<20ms", label: "Signal-to-inference — faster than human perception" },
];

const OUTPUTS = [
  { label: "Keyboard",    d: "M4 6h16a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V8a2 2 0 012-2z" },
  { label: "Prosthetics", d: "M14 9V5a3 3 0 00-3-3l-4 9v11h11.28a2 2 0 002-1.7l1.38-9a2 2 0 00-2-2.3zM7 22H4a2 2 0 01-2-2v-7a2 2 0 012-2h3" },
  { label: "Computer",    d: "M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" },
  { label: "Custom",      d: "M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" },
];

function FlowArrow({ label }: { label: string }) {
  return (
    <div className="flex-1 flex flex-col items-center gap-1 min-w-[32px]">
      <style>{`@keyframes axon-flow{from{stroke-dashoffset:18}to{stroke-dashoffset:0}}`}</style>
      <svg width="100%" height="12" viewBox="0 0 80 12" preserveAspectRatio="none" overflow="visible">
        <line
          x1="2" y1="6" x2="66" y2="6"
          stroke="rgba(237,90,31,0.45)" strokeWidth="1.5" strokeDasharray="4 4"
          style={{ animation: "axon-flow 0.9s linear infinite" }}
        />
        <polyline
          points="62,2 76,6 62,10"
          fill="none" stroke="#ED5A1F" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
        />
      </svg>
      <span className="text-[9px] font-mono hidden sm:inline" style={{ color: "rgba(237,90,31,0.55)" }}>{label}</span>
    </div>
  );
}

export function MarketSection() {
  return (
    <section className="py-24 px-4 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="mb-14"
        >
          <p className="mb-4 text-xs font-mono uppercase" style={{ color: "#ED5A1F", letterSpacing: "0.2em" }}>The Opportunity</p>
          <h2 className="text-3xl text-foreground sm:text-4xl lg:text-5xl max-w-2xl" style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", lineHeight: 0.95 }}>
            Bioelectric computing is a <em style={{ fontStyle: "italic", color: "#ED5A1F" }}>platform shift.</em>
          </h2>
          <p className="mt-5 max-w-2xl text-base sm:text-lg text-muted-foreground leading-relaxed">
            The wearable input market is a $10B+ category. The interface layer — translating
            biological intent to digital action — is still wide open. Axonnic is building
            the infrastructure.
          </p>
          <p className="mt-4 max-w-2xl text-sm text-muted-foreground/70 leading-relaxed">
            Three curves crossed simultaneously: dry-electrode arrays that cost £10,000 per
            channel now cost under £50; Meta's $1B CTRL-Labs acquisition validated the
            category but placed the bet on AR glasses on a five-year horizon, leaving the
            consumer and gaming window open; and transformer-based processing turned what
            required a 2019 PhD thesis into a fine-tune. Unlike existing products limited
            to wrist-snap gestures, Axonnic reads the whole forearm — 32 to 100+ channels
            — resolving individual fingers, not just gross movements.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-14">
          {STATS.map(({ value, label }, i) => (
            <motion.div
              key={label}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.5, delay: i * 0.1, ease: "easeOut" }}
              className="rounded-2xl border border-border bg-[#142552] p-8"
            >
              <p
                className="text-4xl sm:text-5xl mb-3"
                style={{ fontFamily: "var(--font-fraunces), serif", fontWeight: 300, letterSpacing: "-0.025em", background: "linear-gradient(135deg, #ED5A1F, #F47A45)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}
              >
                {value}
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed">{label}</p>
            </motion.div>
          ))}
        </div>

        {/* Architecture pipeline diagram */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, delay: 0.3, ease: "easeOut" }}
          className="relative w-full rounded-2xl border border-border bg-[#142552] overflow-hidden"
          style={{ aspectRatio: "16/7" }}
        >
          {/* Dot grid background */}
          <div
            className="absolute inset-0 opacity-[0.035]"
            style={{ backgroundImage: "radial-gradient(circle at 1px 1px, rgba(242,234,214,1) 1px, transparent 0)", backgroundSize: "28px 28px" }}
          />
          {/* Central glow */}
          <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse 60% 60% at 50% 50%, rgba(237,90,31,0.07) 0%, transparent 70%)" }} />

          <div className="absolute inset-0 flex items-center justify-center px-6 sm:px-12 lg:px-20">
            <div className="w-full max-w-2xl flex items-center gap-2 sm:gap-4">

              {/* Sensor block */}
              <div className="flex flex-col items-center gap-2 shrink-0">
                <div
                  className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl sm:rounded-2xl flex items-center justify-center"
                  style={{ border: "1px solid rgba(237,90,31,0.3)", background: "rgba(237,90,31,0.07)" }}
                >
                  <svg className="w-7 h-6 sm:w-9 sm:h-8" viewBox="0 0 36 28" fill="none">
                    <rect x="1" y="1" width="34" height="26" rx="5" stroke="rgba(237,90,31,0.35)" strokeWidth="1.2" />
                    {[0, 1, 2, 3].flatMap((col) =>
                      [0, 1].map((row) => {
                        const cx = 6 + col * 8;
                        const cy = 8 + row * 10;
                        const active = (col + row) % 2 === 0;
                        return (
                          <circle key={`${col}-${row}`} cx={cx} cy={cy} r="2.2"
                            fill={active ? "#ED5A1F" : "rgba(237,90,31,0.22)"}
                          />
                        );
                      })
                    )}
                  </svg>
                </div>
                <div className="text-center">
                  <p className="text-[10px] sm:text-[11px] font-mono" style={{ color: "rgba(242,234,214,0.85)" }}>32-ch HD-sEMG</p>
                  <p className="text-[8px] sm:text-[9px] font-mono hidden sm:block mt-0.5" style={{ color: "rgba(242,234,214,0.4)" }}>forearm surface</p>
                </div>
              </div>

              <FlowArrow label="raw signal" />

              {/* Runtime block */}
              <div className="flex flex-col items-center gap-2 shrink-0">
                <div
                  className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl sm:rounded-2xl flex items-center justify-center"
                  style={{ border: "1px solid rgba(237,90,31,0.5)", background: "rgba(237,90,31,0.1)", boxShadow: "0 0 28px rgba(237,90,31,0.12)" }}
                >
                  <div className="scale-75 sm:scale-100">
                    <AxonnicMark size={32} color="#ED5A1F" strokeWidth={7} />
                  </div>
                </div>
                <div className="text-center">
                  <p className="text-[10px] sm:text-[11px] font-mono" style={{ color: "rgba(242,234,214,0.85)" }}>Axonnic Runtime</p>
                  <p className="text-[8px] sm:text-[9px] font-mono hidden sm:block mt-0.5" style={{ color: "rgba(242,234,214,0.4)" }}>on-device ONNX · &lt;20ms</p>
                </div>
              </div>

              <FlowArrow label="intent class" />

              {/* Outputs block */}
              <div className="flex flex-col items-center gap-2 shrink-0">
                <div className="grid grid-cols-2 gap-1 sm:gap-1.5">
                  {OUTPUTS.map(({ label, d }) => (
                    <div
                      key={label}
                      className="flex flex-col items-center gap-0.5 sm:gap-1 rounded-lg px-2 py-1.5 sm:px-2.5 sm:py-2"
                      style={{ border: "1px solid rgba(242,234,214,0.1)", background: "rgba(242,234,214,0.04)" }}
                    >
                      <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5" viewBox="0 0 24 24" fill="none" stroke="rgba(242,234,214,0.55)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d={d} />
                      </svg>
                      <span className="text-[8px] sm:text-[9px] font-mono" style={{ color: "rgba(242,234,214,0.45)" }}>{label}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[8px] sm:text-[9px] font-mono hidden sm:block" style={{ color: "rgba(242,234,214,0.4)" }}>any application</p>
              </div>

            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
