/** Same strings as data/live_demo/trial_labels.json (six canonical movements). */
export const CANONICAL_MOVEMENTS = [
  "fist",
  "Wrist Flexion",
  "side",
  "3-Finger Flexion",
  "3-Finger Extension",
  "Wrist Extension",
] as const;

export const MOVEMENT_OTHER = "other" as const;

export type MovementChoice = (typeof CANONICAL_MOVEMENTS)[number] | typeof MOVEMENT_OTHER;

export const MOVEMENT_SELECT_OPTIONS: readonly string[] = [
  ...CANONICAL_MOVEMENTS,
  MOVEMENT_OTHER,
];
