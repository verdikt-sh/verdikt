import type { Message } from "~/lib/page-messages";

export type FlowFormCode =
  | "FLOW_FORM.MISSING"
  | "FLOW_FORM.OTHER_REPO"
  | "FLOW_SUGGEST.FAILED";

export const FLOW_FORM_MESSAGES = {
  "FLOW_FORM.MISSING": { text: "{flow} needs its {input}." },
  "FLOW_FORM.OTHER_REPO": {
    text: "{flow} is not in {repo}. Choose the repository it lives in.",
  },
  "FLOW_SUGGEST.FAILED": { text: "No suggestions: its script failed." },
} as const satisfies Record<FlowFormCode, Message>;
