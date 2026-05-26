"use client";

export function AxonnicMark({
  size = 28,
  color = "#ED5A1F",
  strokeWidth = 7,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-50 -50 100 100"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <g stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <path d="M -28 -38 L -28 38" />
        <path d="M 0 -38 L 0 38" />
        <path d="M 28 -38 L 28 38" />
        <path d="M -28 -8 L 0 14" />
        <path d="M 0 -8 L 28 14" />
      </g>
    </svg>
  );
}
