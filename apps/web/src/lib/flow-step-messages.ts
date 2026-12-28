import type { Message } from "~/lib/page-messages";

export type FlowStepCode =
  | "FLOW_STEP.CODE"
  | "FLOW_STEP.NOT_STARTED"
  | "FLOW_STEP.SIGNAL"
  | "FLOW_STEP.TIMEOUT"
  | "FLOW_STEP.CHANGED"
  | "FLOW_STEP.UNTRUSTED"
  | "FLOW_STEP.WORKTREE_FAILED"
  | "FLOW_STEP.COMMAND_NOT_FOUND"
  | "FLOW_STEP.INTERRUPTED"
  | "FLOW_STEP.STOPPED"
  | "FLOW_STEP.BUDGET"
  | "FLOW_STEP.BUDGET_REACHED"
  | "FLOW_STEP.VARIANT_LEFT"
  | "FLOW_STEP.WORKTREE_HOLDS"
  | "FLOW_STEP.VARIANT_DOCUMENTS"
  | "FLOW_STEP.VARIANT_NO_DOCUMENTS"
  | "FLOW_STEP.READ_ONLY"
  | "FLOW_STEP.NOT_LOADED"
  | "FLOW_STEP.RUNS_NOT_LOADED"
  | "FLOW_STEP.LIMIT_ONCE"
  | "FLOW_STEP.LIMIT"
  | "FLOW_STEP.NO_ANSWER"
  | "FLOW_STEP.UNLISTED_ANSWER"
  | "FLOW_STEP.OVER"
  | "FLOW_STEP.NOT_ASKED"
  | "FLOW_STEP.FILL_FIRST"
  | "FLOW_STEP.AWAITS_APPROVAL"
  | "FLOW_STEP.NOTIFY_FAILED"
  | "FLOW_STEP.LOG_NOT_KEPT"
  | "FLOW_STEP.NEVER_RAN"
  | "FLOW_STEP.STOPPED_BEFORE"
  | "FLOW_STEP.NO_SESSION"
  | "FLOW_STEP.FAILED"
  | "FLOW_STEP.STEP_INTERRUPTED"
  | "FLOW_STEP.MAY_HAVE_ACTED"
  | "FLOW_STEP.RETRY_RERUNS"
  | "FLOW_STEP.RETRIED_WITH_OTHERS"
  | "FLOW_STEP.SKIP_TO"
  | "FLOW_STEP.END_NOT_KEPT"
  | "FLOW_STEP.VARIANT_FAILED"
  | "FLOW_STEP.VARIANT_SKIPPED"
  | "FLOW_STEP.NEEDS"
  | "FLOW_STEP.PAUSED"
  | "FLOW_STEP.PAUSING"
  | "FLOW_STEP.MERGE_CONFLICT"
  | "FLOW_STEP.MERGE_FAILED"
  | "FLOW_STEP.MERGE_MARKERS"
  | "FLOW_STEP.MERGE_AGENT_FAILED"
  | "FLOW_STEP.MERGE_MARKERS_ONE_RUN"
  | "FLOW_STEP.MERGE_AGENT_FAILED_ONE_RUN"
  | "FLOW_STEP.MERGE_DOCUMENTS"
  | "FLOW_STEP.MERGE_CHOICE"
  | "FLOW_STEP.MERGE_CHOICES"
  | "FLOW_STEP.CHANGED_BY_BOTH"
  | "FLOW_STEP.CHANGED_THEN_DELETED"
  | "FLOW_STEP.DELETED_THEN_CHANGED"
  | "FLOW_STEP.CHANGED_SO_FAR_CHANGED"
  | "FLOW_STEP.CHANGED_SO_FAR_DELETED"
  | "FLOW_STEP.DELETED_SO_FAR_CHANGED"
  | "FLOW_STEP.CHOICE_TANGLED"
  | "FLOW_STEP.CHOICE_EDITED"
  | "FLOW_STEP.IN_CONFLICT"
  | "FLOW_STEP.CONFLICT_LEFT"
  | "FLOW_STEP.CONFLICTS_LEFT"
  | "FLOW_STEP.CONFLICT_PUT_BACK"
  | "FLOW_STEP.CONFLICT_STILL_PLAYING"
  | "FLOW_STEP.CONFLICT_NOT_PUT_BACK"
  | "FLOW_STEP.LANE_WORKTREE_MAKING"
  | "FLOW_STEP.LANE_WORKTREE_REMOVED"
  | "FLOW_STEP.SUB_FLOW"
  | "FLOW_STEP.SUB_FLOW_WAITING"
  | "FLOW_STEP.SUB_FLOW_NOT_STARTED"
  | "FLOW_STEP.SUB_FLOW_NOT_HERE"
  | "FLOW_STEP.SUB_FLOW_ITEMS"
  | "FLOW_STEP.SUB_FLOW_DECIDES"
  | "FLOW_STEP.SUB_FLOW_PAUSED"
  | "FLOW_STEP.SUB_FLOW_PAUSING";

export const FLOW_STEP_MESSAGES = {
  "FLOW_STEP.CODE": { text: "Exited with code {code}" },
  "FLOW_STEP.SUB_FLOW": { text: "flow /{flow}" },
  "FLOW_STEP.SUB_FLOW_WAITING": { text: "The sub-flow has not started yet." },
  "FLOW_STEP.SUB_FLOW_NOT_STARTED": {
    text: "The sub-flow did not start; this step failed.",
  },
  "FLOW_STEP.SUB_FLOW_NOT_HERE": {
    text: "This step did not run its sub-flow in this run.",
  },
  "FLOW_STEP.SUB_FLOW_DECIDES": {
    text: "The sub-flow /{flow} waits for a decision",
  },
  "FLOW_STEP.SUB_FLOW_PAUSED": { text: "The sub-flow /{flow} is paused" },
  "FLOW_STEP.SUB_FLOW_PAUSING": {
    text: "The sub-flow /{flow} pauses before its next step",
  },
  "FLOW_STEP.SUB_FLOW_ITEMS": {
    text: "Each item of this step runs the sub-flow in a child run of its own.",
  },
  "FLOW_STEP.NOT_STARTED": { text: "The script could not start." },
  "FLOW_STEP.SIGNAL": { text: "Stopped by {signal}" },
  "FLOW_STEP.TIMEOUT": { text: "Stopped when it reached its time limit." },
  "FLOW_STEP.CHANGED": {
    text: "{path} changed after the run started; it did not run.",
  },
  "FLOW_STEP.UNTRUSTED": {
    text: "{path} is not trusted in this repo; it did not run.",
  },
  "FLOW_STEP.WORKTREE_FAILED": {
    text: "The worktree of this task could not be created; the script did not run.",
  },
  "FLOW_STEP.COMMAND_NOT_FOUND": { text: "`{command}` not found" },
  "FLOW_STEP.INTERRUPTED": {
    text: "Verdikt stopped while this step ran.",
  },
  "FLOW_STEP.STOPPED": { text: "Stopped before it ended." },
  "FLOW_STEP.BUDGET": {
    text: "Stopped when this variant reached its budget; the run went on.",
  },
  "FLOW_STEP.BUDGET_REACHED": { text: "budget reached" },
  "FLOW_STEP.VARIANT_LEFT": { text: "{variant} was not kept" },
  "FLOW_STEP.WORKTREE_HOLDS": {
    text: "The worktree holds {kept}’s version.",
  },
  "FLOW_STEP.VARIANT_DOCUMENTS": {
    text: "The artifacts are documents of the task: on this device, and on the organization's server when it syncs.",
  },
  "FLOW_STEP.VARIANT_NO_DOCUMENTS": {
    text: "None of its artifacts were added to the task.",
  },
  "FLOW_STEP.READ_ONLY": {
    text: "Read-only log. This step runs a command; there is nothing to answer.",
  },
  "FLOW_STEP.NOT_LOADED": { text: "This step could not be loaded." },
  "FLOW_STEP.SKIP_TO": {
    text: "Skip step {step}. Where does the flow go next?",
  },
  "FLOW_STEP.END_NOT_KEPT": { text: "how it ended was not kept" },
  "FLOW_STEP.VARIANT_FAILED": { text: "failed, set aside" },
  "FLOW_STEP.VARIANT_SKIPPED": { text: "skipped, set aside" },
  "FLOW_STEP.OVER": { text: "This step is over." },
  "FLOW_STEP.NOT_ASKED": {
    text: "This step has not asked its question yet.",
  },
  "FLOW_STEP.FILL_FIRST": { text: "Fill in {fields} first." },
  "FLOW_STEP.NOTIFY_FAILED": {
    text: "Notify failed: {script}. You can still answer here.",
  },
  "FLOW_STEP.AWAITS_APPROVAL": {
    text: "This step runs once you approve it; rejecting it ends the run.",
  },
  "FLOW_STEP.NEVER_RAN": {
    text: "This step ended its run before it ran.",
  },
  "FLOW_STEP.STOPPED_BEFORE": { text: "This step was stopped before it ran." },
  "FLOW_STEP.LOG_NOT_KEPT": { text: "The log of this run was not kept." },
  "FLOW_STEP.NO_SESSION": { text: "This step has no session to open." },
  "FLOW_STEP.RUNS_NOT_LOADED": {
    text: "The other runs of this step could not be loaded.",
  },
  "FLOW_STEP.LIMIT_ONCE": {
    text: "Went back to {target} 1 time, the most this flow allows",
  },
  "FLOW_STEP.LIMIT": {
    text: "Went back to {target} {max} times, the most this flow allows",
  },
  "FLOW_STEP.NO_ANSWER": { text: "Step {step} gave no answer" },
  "FLOW_STEP.UNLISTED_ANSWER": {
    text: 'Step {step} answered "{answer}", which its next: does not list',
  },
  "FLOW_STEP.FAILED": { text: "Step {step} failed" },
  "FLOW_STEP.STEP_INTERRUPTED": { text: "Step {step} was stopped" },
  "FLOW_STEP.MAY_HAVE_ACTED": {
    text: "This step may already have acted.",
  },
  "FLOW_STEP.RETRY_RERUNS": { text: "Retry runs {variants} again." },
  "FLOW_STEP.RETRIED_WITH_OTHERS": {
    text: "This variant failed. Retry on an interrupted variant runs {variants} again.",
  },
  "FLOW_STEP.NEEDS": {
    text: "Step {step} needs the outputs of {steps}, which did not run",
  },
  "FLOW_STEP.PAUSED": { text: "The flow is paused" },
  "FLOW_STEP.PAUSING": { text: "The flow pauses before its next step" },
  "FLOW_STEP.MERGE_CONFLICT": {
    text: "Some parts conflict with each other, so nothing was merged into the task. Every lane keeps its worktree.",
  },
  "FLOW_STEP.MERGE_FAILED": {
    text: "Git could not merge the parts, so nothing was merged into the task. Every lane keeps its worktree.",
  },
  "FLOW_STEP.MERGE_MARKERS": {
    text: "The agent left conflict markers in the task's files. Resolve them in its session, or leave the part out.",
  },
  "FLOW_STEP.MERGE_AGENT_FAILED": {
    text: "The agent stopped on an error before the conflict was resolved. Resolve it in its session, or leave the part out.",
  },
  "FLOW_STEP.MERGE_MARKERS_ONE_RUN": {
    text: "The agent left conflict markers in the task's files. Resolve them in the files, then go on from its session, or leave the part out.",
  },
  "FLOW_STEP.MERGE_AGENT_FAILED_ONE_RUN": {
    text: "The agent stopped on an error before the conflict was resolved. Resolve it in the files, then go on from its session, or leave the part out.",
  },
  "FLOW_STEP.MERGE_DOCUMENTS": {
    text: "The parts were merged into the task's files, but some of their documents could not be brought back. Every lane keeps its worktree.",
  },
  "FLOW_STEP.MERGE_CHOICE": {
    text: "Git could not combine some files. Choose the version to keep, or leave the part out.",
  },
  "FLOW_STEP.MERGE_CHOICES": {
    text: "Choose the version to keep of each file",
    detail: "{chosen} of {count} chosen. The merge goes on after the last one.",
  },
  "FLOW_STEP.CHANGED_BY_BOTH": {
    text: "{side} and {lane} both changed {file}",
  },
  "FLOW_STEP.CHANGED_THEN_DELETED": {
    text: "{side} changed {file}, {lane} deleted it",
  },
  "FLOW_STEP.DELETED_THEN_CHANGED": {
    text: "{side} deleted {file}, {lane} changed it",
  },
  "FLOW_STEP.CHANGED_SO_FAR_CHANGED": {
    text: "The files so far and {lane} both changed {file}",
  },
  "FLOW_STEP.CHANGED_SO_FAR_DELETED": {
    text: "The files so far changed {file}, {lane} deleted it",
  },
  "FLOW_STEP.DELETED_SO_FAR_CHANGED": {
    text: "The files so far no longer have {file}, {lane} changed it",
  },
  "FLOW_STEP.CHOICE_TANGLED": {
    text: "Git could not combine {files}: they were moved, deleted or replaced on both sides",
  },
  "FLOW_STEP.CHOICE_EDITED": {
    text: "{file} was changed since the merge. Keeping another version replaces it.",
  },
  "FLOW_STEP.IN_CONFLICT": {
    text: "The conflict of {lane} is still in the task's files, so this step cannot be skipped.",
  },
  "FLOW_STEP.CONFLICT_LEFT": {
    text: "{files} still has a conflict",
    detail: "Putting the files back keeps the current version in git.",
  },
  "FLOW_STEP.CONFLICTS_LEFT": {
    text: "{files} still have a conflict",
    detail: "Putting the files back keeps the current version in git.",
  },
  "FLOW_STEP.CONFLICT_PUT_BACK": {
    text: "The files are back as before the merge",
    detail:
      "{title} · {files}. The version they replaced is kept in commit {commit}: run git show {commit} in the worktree to see it.",
  },
  "FLOW_STEP.CONFLICT_STILL_PLAYING": {
    text: "The files were not put back",
    detail: "A flow of this task is still running or stopping.",
  },
  "FLOW_STEP.CONFLICT_NOT_PUT_BACK": {
    text: "The files could not be put back",
    detail: "Nothing you wrote is lost. Try again in a moment.",
  },
  "FLOW_STEP.LANE_WORKTREE_MAKING": {
    text: "Its own worktree is being made",
  },
  "FLOW_STEP.LANE_WORKTREE_REMOVED": {
    text: "Its own worktree was removed",
  },
} as const satisfies Record<FlowStepCode, Message>;
