export const GRID_COLOR = "rgba(148, 163, 184, 0.18)";
export const TICK_COLOR = "rgba(148, 163, 184, 0.8)";

const CHANNEL_COLOR_PALETTE = [
  "#60a5fa",
  "#34d399",
  "#f59e0b",
  "#f472b6",
  "#a78bfa",
  "#22d3ee",
  "#fb7185",
  "#84cc16",
];

export function channelColor(channelIndex: number): string {
  if (channelIndex < 0) return CHANNEL_COLOR_PALETTE[0];
  return CHANNEL_COLOR_PALETTE[channelIndex % CHANNEL_COLOR_PALETTE.length];
}

export function channelBgColor(channelIndex: number): string {
  const hexColor = channelColor(channelIndex).replace("#", "");
  const r = parseInt(hexColor.slice(0, 2), 16);
  const g = parseInt(hexColor.slice(2, 4), 16);
  const b = parseInt(hexColor.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, 0.18)`;
}
