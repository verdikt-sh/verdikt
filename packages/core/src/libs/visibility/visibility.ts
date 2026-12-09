export const VISIBILITY = {
  PRIVATE: "private",
  ORGANIZATION: "organization",
} as const;

export type Visibility = (typeof VISIBILITY)[keyof typeof VISIBILITY];

const VISIBILITY_VALUES: readonly Visibility[] = Object.values(VISIBILITY);

function isVisibility(stored: string): stored is Visibility {
  return VISIBILITY_VALUES.some((value) => value === stored);
}

export function readVisibility(stored: string): Visibility {
  return isVisibility(stored) ? stored : VISIBILITY.PRIVATE;
}
