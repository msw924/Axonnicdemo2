import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Axonnic — Bioelectric Computing Platform";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const BARS = Array.from({ length: 48 }, (_, i) => ({
  height: Math.max(6, Math.round(18 + Math.sin(i * 0.55) * 40 + Math.sin(i * 1.2) * 24)),
  opacity: parseFloat((0.28 + Math.sin(i * 0.38) * 0.28).toFixed(2)),
  shade: i % 3 === 0 ? "#C9430F" : i % 3 === 1 ? "#ED5A1F" : "#F47A45",
}));

export default function OGImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: 1200,
          height: 630,
          display: "flex",
          flexDirection: "column",
          background: "#0D1A3C",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* Glow — top right */}
        <div
          style={{
            position: "absolute",
            top: -200,
            right: -120,
            width: 640,
            height: 640,
            borderRadius: 320,
            background: "#ED5A1F",
            opacity: 0.13,
          }}
        />
        {/* Glow — bottom left */}
        <div
          style={{
            position: "absolute",
            bottom: -80,
            left: 80,
            width: 380,
            height: 380,
            borderRadius: 190,
            background: "#ED5A1F",
            opacity: 0.07,
          }}
        />

        {/* Main content */}
        <div
          style={{
            display: "flex",
            flex: 1,
            alignItems: "center",
            padding: "0 80px",
          }}
        >
          {/* Left: copy */}
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            {/* Logo row */}
            <div style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 44 }}>
              <svg width="46" height="46" viewBox="-50 -50 100 100" fill="none">
                <path d="M -28 -38 L -28 38" stroke="#ED5A1F" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M 0 -38 L 0 38" stroke="#ED5A1F" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M 28 -38 L 28 38" stroke="#ED5A1F" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M -28 -8 L 0 14" stroke="#ED5A1F" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M 0 -8 L 28 14" stroke="#ED5A1F" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span
                style={{
                  fontSize: 28,
                  fontWeight: 300,
                  color: "#F2EAD6",
                  letterSpacing: "-0.012em",
                  fontStyle: "italic",
                }}
              >
                axonnic
              </span>
            </div>

            {/* Eyebrow */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                marginBottom: 20,
                fontSize: 12,
                color: "#ED5A1F",
                letterSpacing: "0.2em",
                textTransform: "uppercase",
              }}
            >
              <div style={{ width: 24, height: 1, background: "#ED5A1F" }} />
              Bioelectric Computing Platform
            </div>

            {/* Headline */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                fontSize: 60,
                fontWeight: 300,
                lineHeight: 1.0,
                letterSpacing: "-0.025em",
                marginBottom: 28,
                maxWidth: 540,
              }}
            >
              <span style={{ color: "#F2EAD6" }}>Your muscles are</span>
              <span style={{ color: "#ED5A1F", fontStyle: "italic" }}>already digital.</span>
            </div>

            {/* Sub */}
            <div
              style={{
                display: "flex",
                fontSize: 19,
                color: "#6E7791",
                letterSpacing: "0.01em",
                maxWidth: 480,
              }}
            >
              {"< 20ms latency · On-device AI · No cloud required"}
            </div>
          </div>

          {/* Right: EMG bars */}
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              height: 310,
              gap: 4,
              marginLeft: 48,
            }}
          >
            {BARS.map((bar, i) => (
              <div
                key={i}
                style={{
                  width: 10,
                  height: `${bar.height}%`,
                  borderRadius: 4,
                  background: bar.shade,
                  opacity: bar.opacity,
                }}
              />
            ))}
          </div>
        </div>

        {/* Bottom bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "18px 80px",
            borderTop: "1px solid rgba(242, 234, 214, 0.14)",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 13,
              color: "#6E7791",
              letterSpacing: "0.14em",
              textTransform: "uppercase",
            }}
          >
            axonnic.com
          </div>
          <div style={{ display: "flex", gap: 32 }}>
            {["32-channel HD-sEMG", "On-device ONNX inference", "Oxford · 2026"].map((s) => (
              <div
                key={s}
                style={{
                  display: "flex",
                  fontSize: 12,
                  color: "rgba(110, 119, 145, 0.65)",
                  letterSpacing: "0.1em",
                }}
              >
                {s}
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
