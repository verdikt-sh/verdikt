export type RunPlaceCode =
  | "RUN_PLACE.CHECKOUT"
  | "RUN_PLACE.WORKTREE"
  | "RUN_PLACE.CHECKOUT_NAME";

export const RUN_PLACE_MESSAGES = {
  "RUN_PLACE.CHECKOUT": { text: "Runs in your checkout, with no worktree." },
  "RUN_PLACE.WORKTREE": { text: "Runs in its own worktree." },
  "RUN_PLACE.CHECKOUT_NAME": { text: "{title}, in your checkout" },
} as const;
