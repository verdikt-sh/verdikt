export type FlowRunCode =
  | "FLOW.STEP_NOT_STARTED"
  | "FLOW.STEP_NOT_RERUN"
  | "FLOW.ROUND_NOT_STARTED"
  | "FLOW.STEP_NOT_SKIPPED"
  | "FLOW.STEP_NOT_CONTINUED"
  | "FLOW.RUN_NOT_RESTARTED"
  | "FLOW.RUN_NOT_STARTED_AGAIN"
  | "FLOW.CODE_PUT_BACK"
  | "FLOW_STEP.NOT_REVIEWED"
  | "FLOW.RUN_AGAIN_FLOW_GONE"
  | "FLOW.RUN_AGAIN_NOT_REACHED"
  | "FLOW.RUN_AGAIN_UNCHANGED"
  | "FLOW.RUN_AGAIN_COMPARING"
  | "FLOW.RUN_AGAIN_NOT_COMPARED"
  | "FLOW.RUN_AGAIN_NO_VARIANTS"
  | "FLOW.RUN_NOT_PAUSED"
  | "FLOW.RUN_NOT_RESUMED"
  | "FLOW.RUN_NOT_STOPPED"
  | "FLOW.VALUE_NOT_ENTERED"
  | "FLOW.STEP_NOT_ANSWERED"
  | "FLOW.STEP_NOT_APPROVED"
  | "FLOW.STEP_NOT_REJECTED"
  | "FLOW.LANE_NOT_LEFT_OUT"
  | "FLOW.VERSION_NOT_WRITTEN"
  | "FLOW.VERSION_NOT_OPEN"
  | "FLOW.STEP_FAILED"
  | "FLOW.STEP_FAILED_NAME"
  | "FLOW.PAUSED_NAME"
  | "FLOW.PAUSING_NAME"
  | "FLOW.SUB_FLOW_DECIDES_NAME"
  | "FLOW.SUB_FLOW_STATE_NAME";

export const FLOW_RUN_MESSAGES = {
  "FLOW.STEP_FAILED": {
    text: "A flow step failed, was interrupted or stopped at its budget",
  },
  "FLOW.STEP_FAILED_NAME": { text: "Step failed" },
  "FLOW.PAUSED_NAME": { text: "Paused" },
  "FLOW.PAUSING_NAME": { text: "Pausing" },
  "FLOW.SUB_FLOW_DECIDES_NAME": { text: "Sub-flow waits for a decision" },
  "FLOW.SUB_FLOW_STATE_NAME": { text: "Sub-flow {state}" },
  "FLOW.STEP_NOT_STARTED": { text: "The next step could not start." },
  "FLOW.STEP_NOT_RERUN": { text: "The step could not run again." },
  "FLOW.ROUND_NOT_STARTED": { text: "One more round could not start." },
  "FLOW.STEP_NOT_SKIPPED": { text: "The step could not be skipped." },
  "FLOW.STEP_NOT_CONTINUED": { text: "The step could not go on." },
  "FLOW.RUN_NOT_RESTARTED": { text: "The run could not restart." },
  "FLOW.CODE_PUT_BACK": {
    text: "Verdikt closed while it was changing the files of this worktree.",
    detail: "It put them all back: nothing started, and nothing was lost.",
  },
  "FLOW.RUN_NOT_STARTED_AGAIN": { text: "The flow could not run again." },
  "FLOW_STEP.NOT_REVIEWED": { text: "The step could not start." },
  "FLOW.RUN_AGAIN_FLOW_GONE": {
    text: "/{flow} cannot be launched from here any more.",
  },
  "FLOW.RUN_AGAIN_NOT_REACHED": {
    text: "This run ended before the steps that changed",
  },
  "FLOW.RUN_AGAIN_UNCHANGED": {
    text: "The flow has not changed since this run",
  },
  "FLOW.RUN_AGAIN_COMPARING": { text: "Looking for changes in this task…" },
  "FLOW.RUN_AGAIN_NOT_COMPARED": {
    text: "The flow could not be compared with this run",
  },
  "FLOW.RUN_AGAIN_NO_VARIANTS": {
    text: "This run has no variants to run again.",
  },
  "FLOW.RUN_NOT_PAUSED": { text: "The flow could not be paused." },
  "FLOW.RUN_NOT_RESUMED": { text: "The flow could not resume." },
  "FLOW.RUN_NOT_STOPPED": { text: "The flow could not be stopped." },
  "FLOW.VALUE_NOT_ENTERED": { text: "The value could not be entered." },
  "FLOW.STEP_NOT_ANSWERED": { text: "The answer could not be sent." },
  "FLOW.STEP_NOT_APPROVED": { text: "The step could not be approved." },
  "FLOW.STEP_NOT_REJECTED": { text: "The step could not be rejected." },
  "FLOW.LANE_NOT_LEFT_OUT": { text: "The part could not be left out." },
  "FLOW.VERSION_NOT_WRITTEN": {
    text: "The version could not be written.",
  },
  "FLOW.VERSION_NOT_OPEN": {
    text: "This file no longer waits for a choice. No file was changed.",
  },
} as const satisfies Record<FlowRunCode, { text: string; detail?: string }>;
