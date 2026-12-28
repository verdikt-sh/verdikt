import type { Message } from "~/lib/page-messages";

type OutputCode =
  | "OUTPUT.CHANGED"
  | "OUTPUT.UNTRUSTED"
  | "OUTPUT.NO_WORKTREE"
  | "OUTPUT.TIMED_OUT"
  | "OUTPUT.TOO_BIG"
  | "OUTPUT.EXITED"
  | "OUTPUT.INVALID"
  | "OUTPUT.NOT_COPIED";

const OUTPUT_MESSAGES = {
  "OUTPUT.CHANGED": {
    text: "{path} changed after the run started; it did not run.",
  },
  "OUTPUT.UNTRUSTED": {
    text: "{path} is not trusted in this repo; it did not run.",
  },
  "OUTPUT.NO_WORKTREE": {
    text: "This task has no worktree; {path} did not run.",
  },
  "OUTPUT.TIMED_OUT": {
    text: "{path} was stopped when it reached 10 seconds.",
  },
  "OUTPUT.TOO_BIG": { text: "{path} printed more than 16 KB." },
  "OUTPUT.EXITED": { text: "{path} failed." },
  "OUTPUT.INVALID": {
    text: "{path} printed no state Verdikt can read.",
  },
  "OUTPUT.NOT_COPIED": {
    text: "Couldn't copy it",
    detail: "Try again in a moment.",
  },
} as const satisfies Record<OutputCode, Message>;

export type FlowFormCode =
  | "FLOW_FORM.MISSING"
  | "FLOW_FORM.NO_VARIANT"
  | "FLOW_FORM.AT_MOST"
  | "FLOW_FORM.AT_LEAST"
  | "FLOW_FORM.TOO_LONG"
  | "FLOW_FORM.OTHER_REPO"
  | "FLOW_FORM.NOT_ON_BRANCH"
  | "FLOW_FORM.REPLACED"
  | "FLOW_FORM.TEXT_MISSING"
  | "FLOW_FORM.PROMPT_MISSING"
  | "FLOW_FORM.NOT_URL"
  | "FLOW_FORM.UNREADABLE"
  | "FLOW_FORM.SECRET_AGAIN"
  | "FLOW_FORM.SKILL_GONE"
  | "FLOW_FORM.SKILLS_LOADING"
  | "FLOW_FORM.SKILLS_NOT_LOADED"
  | "FLOW_SUGGEST.UNTRUSTED"
  | "FLOW_SUGGEST.FAILED"
  | OutputCode;

export const FLOW_FORM_MESSAGES = {
  "FLOW_FORM.MISSING": { text: "{flow} needs its {input}." },
  "FLOW_FORM.NO_VARIANT": { text: "Check at least one variant." },
  "FLOW_FORM.AT_MOST": { text: "{max} at most." },
  "FLOW_FORM.AT_LEAST": { text: "{min} at least." },
  "FLOW_FORM.TOO_LONG": {
    text: "{limit} characters at most. Put the rest in a file.",
  },
  "FLOW_FORM.NOT_ON_BRANCH": {
    text: "{flow} is not on {branch}. Pick another branch, or another flow.",
  },
  "FLOW_FORM.OTHER_REPO": {
    text: "{flow} is not in {repo}. Choose the repository it lives in.",
  },
  "FLOW_FORM.REPLACED": { text: "Your personal {flow} replaces it." },
  "FLOW_FORM.TEXT_MISSING": { text: "Say what {flow} should work on." },
  "FLOW_FORM.PROMPT_MISSING": { text: "Say what you want first." },
  "FLOW_FORM.NOT_URL": {
    text: "A web address, such as https://example.com.",
  },
  "FLOW_FORM.UNREADABLE": { text: "Finish this value, or empty it." },
  "FLOW_FORM.SECRET_AGAIN": {
    text: "Type {inputs} again: a new task does not copy a secret.",
  },
  "FLOW_FORM.SKILL_GONE": {
    text: "/{skill} is not offered here any more. Choose another skill.",
  },
  "FLOW_FORM.SKILLS_LOADING": { text: "Loading skills…" },
  "FLOW_FORM.SKILLS_NOT_LOADED": { text: "The skills could not be loaded." },
  "FLOW_SUGGEST.UNTRUSTED": {
    text: "Values are proposed once you approve the scripts of this flow.",
  },
  "FLOW_SUGGEST.FAILED": { text: "No suggestions: its script failed." },
  ...OUTPUT_MESSAGES,
} as const satisfies Record<FlowFormCode, Message>;
