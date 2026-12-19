export type FlowRunCode =
  | "FLOW.STEP_NOT_STARTED"
  | "FLOW.STEP_NOT_RERUN"
  | "FLOW.ROUND_NOT_STARTED"
  | "FLOW.STEP_NOT_SKIPPED"
  | "FLOW.RUN_NOT_RESTARTED"
  | "FLOW.RUN_NOT_PAUSED"
  | "FLOW.RUN_NOT_RESUMED"
  | "FLOW.RUN_NOT_STOPPED"
  | "FLOW.VALUE_NOT_ENTERED"
  | "FLOW.STEP_NOT_ANSWERED"
  | "FLOW.STEP_NOT_APPROVED"
  | "FLOW.STEP_NOT_REJECTED";

export const FLOW_RUN_MESSAGES = {
  "FLOW.STEP_NOT_STARTED": { text: "The next step could not start." },
  "FLOW.STEP_NOT_RERUN": { text: "The step could not run again." },
  "FLOW.ROUND_NOT_STARTED": { text: "One more round could not start." },
  "FLOW.STEP_NOT_SKIPPED": { text: "The step could not be skipped." },
  "FLOW.RUN_NOT_RESTARTED": { text: "The run could not restart." },
  "FLOW.RUN_NOT_PAUSED": { text: "The flow could not be paused." },
  "FLOW.RUN_NOT_RESUMED": { text: "The flow could not resume." },
  "FLOW.RUN_NOT_STOPPED": { text: "The flow could not be stopped." },
  "FLOW.VALUE_NOT_ENTERED": { text: "The value could not be entered." },
  "FLOW.STEP_NOT_ANSWERED": { text: "The answer could not be sent." },
  "FLOW.STEP_NOT_APPROVED": { text: "The step could not be approved." },
  "FLOW.STEP_NOT_REJECTED": { text: "The step could not be rejected." },
} as const satisfies Record<FlowRunCode, { text: string }>;
