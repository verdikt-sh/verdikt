import type { Message } from "~/lib/page-messages";

export type StepTestCode =
  | "STEP_TEST.UNTRUSTED"
  | "STEP_TEST.CHANGED"
  | "STEP_TEST.SECRETS_MISSING"
  | "STEP_TEST.SECRETS_UNREADABLE"
  | "STEP_TEST.WORKTREE"
  | "STEP_TEST.TIMEOUT"
  | "STEP_TEST.NOT_STARTED";

export const STEP_TEST_MESSAGES = {
  "STEP_TEST.UNTRUSTED": {
    text: "{path} is not approved yet",
    detail: "A test refuses what a launch refuses: nothing ran.",
  },
  "STEP_TEST.CHANGED": {
    text: "{path} changed since you approved it",
    detail: "A test refuses what a launch refuses: nothing ran.",
  },
  "STEP_TEST.SECRETS_MISSING": {
    text: "{names} is not set",
    detail: "Nothing ran. Add it, then run the test again.",
  },
  "STEP_TEST.SECRETS_UNREADABLE": {
    text: "Verdikt could not read the secrets it keeps",
    detail: "Nothing ran. Check them, then run the test again.",
  },
  "STEP_TEST.WORKTREE": {
    text: "The throwaway worktree of this test could not be created",
    detail: "Nothing ran.",
  },
  "STEP_TEST.TIMEOUT": {
    text: "Stopped when it reached its time limit.",
  },
  "STEP_TEST.NOT_STARTED": { text: "This test could not start." },
} as const satisfies Record<StepTestCode, Message>;
