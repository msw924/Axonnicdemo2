export function generateSignal(ch: number, t: number): number {
  const base = 0.18 * Math.sin(2 * Math.PI * 3.7 * t + ch * 0.8);
  const burst = Math.random() < 0.008 ? 0.7 + 0.4 * Math.random() : 0.06 + 0.04 * Math.random();
  const noise = (Math.random() - 0.5) * 0.1;
  const harmonic = 0.08 * Math.sin(2 * Math.PI * 11.3 * t + ch * 1.4);
  return base * burst + noise + harmonic;
}
