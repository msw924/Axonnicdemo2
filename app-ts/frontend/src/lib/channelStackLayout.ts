/** Row height for stacked channel charts from container size. */

export const BOTTOM_AXIS_RESERVE_PX = 32;

export const MIN_ROW_PX_DESKTOP = 14;
export const MIN_ROW_PX_MOBILE = 10;
export const MAX_ROW_PX = 28;

export function getRowHeightPx(
  containerHeightPx: number,
  numChannels: number,
  isSmallScreen: boolean
): number {
  if (numChannels <= 0) return MIN_ROW_PX_DESKTOP;
  const usable = Math.max(0, containerHeightPx - BOTTOM_AXIS_RESERVE_PX);
  const raw = Math.floor(usable / numChannels);
  const minR = isSmallScreen ? MIN_ROW_PX_MOBILE : MIN_ROW_PX_DESKTOP;
  return Math.min(MAX_ROW_PX, Math.max(minR, raw));
}
