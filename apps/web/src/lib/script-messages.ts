const SCRIPT_DECLINED_DETAIL =
  "You chose not to run {file}. Nothing ran. The worktree is ready at {worktree}.";

const SCRIPT_FAILED_DETAIL =
  "Fix the script or what it needs, then run it again.";

export const SCRIPT_MESSAGES = {
  "SCRIPT.NOT_LOADED": { text: "The scripts of this task could not be read." },
  "SCRIPT.WAITING": {
    text: "Waiting for your decision on {file}",
    detail: "The worktree is ready. The script runs only once you trust it.",
  },
  "SCRIPT.LAUNCH_DECLINED": {
    text: "launch did not run, so the agent has not started",
    detail: SCRIPT_DECLINED_DETAIL,
  },
  "SCRIPT.LAUNCH_DECLINED_STEP": {
    text: "launch did not run, so the step has not started",
    detail: SCRIPT_DECLINED_DETAIL,
  },
  "SCRIPT.TEARDOWN_DECLINED": {
    text: "teardown did not run",
    detail: SCRIPT_DECLINED_DETAIL,
  },
  "SCRIPT.RUNNING": {
    text: "Running {file}. The agent starts when it passes.",
  },
  "SCRIPT.STILL_RUNNING": {
    text: "{file} is still running, after more than 10 minutes.",
    action: "Stop it",
  },
  "SCRIPT.LAUNCH_FAILED": {
    text: "launch failed, so the agent has not started.",
    detail: SCRIPT_FAILED_DETAIL,
    action: "Run again",
  },
  "SCRIPT.LAUNCH_FAILED_STEP": {
    text: "launch failed, so this step has not started.",
    detail: SCRIPT_FAILED_DETAIL,
    action: "Run again",
  },
  "SCRIPT.TEARDOWN_FAILED": {
    text: "teardown failed.",
    detail: SCRIPT_FAILED_DETAIL,
    action: "Run again",
  },
  "SCRIPT.EXITED": { text: "{file} exited with code {code} after {seconds}s" },
  "SCRIPT.STOPPED_EARLY": { text: "{file} stopped before it could end" },
  "SCRIPT.DROPPED": { text: "earlier lines of the log were dropped" },
  "SCRIPT.SIGNALED": {
    text: "{file} was ended by {signal} after {seconds}s",
  },
  "SCRIPT.NOT_STARTED": {
    text: "{file} could not be started: the interpreter on its first line was not found",
  },
  "SCRIPT.UNREADABLE": {
    text: "{file} could not be read: it must be a regular file of at most 256 KB, in UTF-8",
  },
  "SCRIPT.INTERRUPTED": { text: "{file} was cut short when Verdikt quit" },
  "SCRIPT.STOPPED": { text: "{file} was stopped" },
  "SCRIPT.NEVER_RAN": {
    text: "{file} never ran: Verdikt quit before it could start",
  },
  "SCRIPT.PATH_SEEN": { text: "PATH seen by {file}:" },
  "SCRIPT.TRUSTED_NOT_LOADED": {
    text: "The repositories you trust could not be read.",
    action: "Try again",
  },
  "SCRIPT.TEMPLATE_NOT_COPIED": {
    text: "Couldn't copy the template",
    detail: "Try again in a moment.",
  },
  "SCRIPT.NOT_PREPARED": {
    text: "{file} could not be prepared to run",
  },
} as const;

export type ScriptCode = keyof typeof SCRIPT_MESSAGES;
