/** Signed log-style transform for bipolar EMG-style signals (mean-centered, +/-). */

export const LOG_SCALE_MODES = ["none", "log10", "ln", "log2", "log5"] as const;

export type LogScaleMode = (typeof LOG_SCALE_MODES)[number];

const LOG_EPS = 1e-15;

function sign(y: number): number {
  return y === 0 ? 0 : y > 0 ? 1 : -1;
}

/**
 * Apply log of |y|+eps with preserved sign, using the requested base (change-of-base).
 * none: identity.
 */
export function transformSample(y: number, mode: LogScaleMode): number {
  if (mode === "none") return y;
  const s = sign(y);
  const a = Math.abs(y) + LOG_EPS;
  switch (mode) {
    case "ln":
      return s * Math.log(a);
    case "log2":
      return s * (Math.log(a) / Math.LN2);
    case "log10":
      return s * Math.log10(a);
    case "log5":
      return s * (Math.log(a) / Math.log(5));
    default:
      return y;
  }
}

export function transformChannel(channel: number[], mode: LogScaleMode): number[] {
  if (mode === "none") return channel;
  return channel.map((v) => transformSample(v, mode));
}

export function logScaleLabel(mode: LogScaleMode): string {
  switch (mode) {
    case "none":
      return "Linear (raw)";
    case "ln":
      return "ln(|y|+ε), sign preserved";
    case "log2":
      return "log₂(|y|+ε), sign preserved";
    case "log10":
      return "log₁₀(|y|+ε), sign preserved";
    case "log5":
      return "log₅(|y|+ε), sign preserved";
    default:
      return mode;
  }
}
