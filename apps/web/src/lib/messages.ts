import type { ExceptionCode } from "@repo/sdk/exception-codes";

import {
  FLOW_FORM_MESSAGES,
  type FlowFormCode,
} from "~/lib/flow-form-messages";
import {
  type Message,
  PAGE_MESSAGES,
  type PageCode,
} from "~/lib/page-messages";

export type { Message };

type PickedUpCode =
  | "PICKED_UP.ARCHIVED_NAME"
  | "PICKED_UP.GONE_NAME"
  | "PICKED_UP.ARCHIVED"
  | "PICKED_UP.GONE";

const PICKED_UP_MESSAGES = {
  "PICKED_UP.ARCHIVED_NAME": { text: "{title}, archived" },
  "PICKED_UP.GONE_NAME": { text: "{title}, removed" },
  "PICKED_UP.ARCHIVED": {
    text: "{memberName} archived this task. Its sessions stay readable, but no new one can start.",
  },
  "PICKED_UP.GONE": {
    text: "{memberName} removed this task. Its sessions stay readable, but no new one can start.",
  },
} as const;

type InsightsCode =
  | "INSIGHTS.PAUSED"
  | "INSIGHTS.NOT_LOADED"
  | "INSIGHTS.SERVER_TOO_OLD"
  | "INSIGHTS.UNREACHABLE"
  | "INSIGHTS.NOT_ALLOWED";

const INSIGHTS_MESSAGES = {
  "INSIGHTS.PAUSED": { text: "Insights are paused" },
  "INSIGHTS.NOT_LOADED": {
    text: "Insights could not be loaded.",
    detail: "Something went wrong on the way. Your work is not affected.",
    action: "Retry",
  },
  "INSIGHTS.SERVER_TOO_OLD": { text: "This server has no Insights yet" },
  "INSIGHTS.UNREACHABLE": {
    text: "Insights come from the server. They show up here when it is back.",
  },
  "INSIGHTS.NOT_ALLOWED": {
    text: "Owners and admins only",
    detail:
      "Insights show what every member of the organization does. Ask an owner or an admin for what you need.",
  },
} as const;

type StorageCode =
  | "STORAGE.RUNNING_OUT"
  | "STORAGE.RUNNING_OUT_MARK"
  | "STORAGE.EVERYONE_TOLD"
  | "STORAGE.CHANGED_MEANWHILE";

const STORAGE_MESSAGES = {
  "STORAGE.RUNNING_OUT": {
    text: "{organisation} is running out of storage.",
    detail: "Ask an admin of {organisation} to sort it out.",
    action: "Dismiss",
  },
  "STORAGE.RUNNING_OUT_MARK": { text: "Running out of storage" },
  "STORAGE.EVERYONE_TOLD": {
    text: "Every owner and admin got a notification, and every member sees a banner asking them to contact an admin.",
  },
  "STORAGE.CHANGED_MEANWHILE": {
    text: "Someone changed this setting meanwhile.",
  },
} as const;

type FlowCode = "FLOWS.NOT_LOADED" | "FLOWS.EMPTY" | "FLOW_START.QUESTION";

const FLOW_MESSAGES = {
  "FLOWS.NOT_LOADED": { text: "Your flows could not be loaded." },
  "FLOWS.EMPTY": {
    text: "No flow yet. Write one in .verdikt/flows/ of a repo or of your home folder.",
  },
  "FLOW_START.QUESTION": {
    text: "Each script runs as you, with the network.",
  },
} as const;

type FlowStepCode =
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
  | "FLOW_STEP.READ_ONLY"
  | "FLOW_STEP.NOT_LOADED"
  | "FLOW_STEP.RUNS_NOT_LOADED"
  | "FLOW_STEP.LIMIT_ONCE"
  | "FLOW_STEP.LIMIT"
  | "FLOW_STEP.NO_ANSWER"
  | "FLOW_STEP.UNLISTED_ANSWER";

const FLOW_STEP_MESSAGES = {
  "FLOW_STEP.CODE": { text: "Exited with code {code}" },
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
  "FLOW_STEP.STOPPED": { text: "Stopped when the task turned off." },
  "FLOW_STEP.READ_ONLY": {
    text: "Read-only log. This step runs a command; there is nothing to answer.",
  },
  "FLOW_STEP.NOT_LOADED": { text: "This step could not be loaded." },
  "FLOW_STEP.RUNS_NOT_LOADED": {
    text: "The other runs of this step could not be loaded.",
  },
  "FLOW_STEP.LIMIT_ONCE": {
    text: "Went back to {target} 1 time, as many as its max: allows",
  },
  "FLOW_STEP.LIMIT": {
    text: "Went back to {target} {max} times, as many as its max: allows",
  },
  "FLOW_STEP.NO_ANSWER": { text: "Step {step} gave no answer" },
  "FLOW_STEP.UNLISTED_ANSWER": {
    text: 'Step {step} answered "{answer}", which its next: does not list',
  },
} as const;

type FlowRunCode = "FLOW_RUN.STEPS_NOT_LOADED";

const FLOW_RUN_MESSAGES = {
  "FLOW_RUN.STEPS_NOT_LOADED": {
    text: "The steps of this run could not be loaded.",
  },
} as const;

type DiagnosticsCode = "DIAGNOSTICS.COPIED" | "DIAGNOSTICS.NOT_COPIED";

const DIAGNOSTICS_MESSAGES = {
  "DIAGNOSTICS.COPIED": { text: "Diagnostics copied" },
  "DIAGNOSTICS.NOT_COPIED": {
    text: "Couldn't copy the diagnostics",
    detail: "Try again in a moment.",
  },
} as const;

type SecretCode =
  | "SECRET.NAME"
  | "SECRET.SHORT"
  | "SECRET.FLOWS"
  | "SECRET.NOT_SAVED"
  | "SECRET.NO_PLACE"
  | "SECRET.NO_KEYRING"
  | "SECRET.FILE_OFFERED"
  | "SECRET.UNREADABLE"
  | "SECRET.UNREADABLE_NOT_SAVED"
  | "SECRET.NOT_LOADED";

const SECRET_MESSAGES = {
  "SECRET.NAME": {
    text: "A name holds capital letters, digits and _, and does not start with a digit.",
  },
  "SECRET.SHORT": {
    text: "Shorter than {shortest} characters is refused: it could not be masked.",
  },
  "SECRET.FLOWS": {
    text: "That flow is not one of yours anymore: pick another.",
  },
  "SECRET.NOT_SAVED": { text: "Verdikt could not save it on {device}." },
  "SECRET.NO_PLACE": {
    text: "Verdikt has nowhere to keep a secret on {device}.",
  },
  "SECRET.NO_KEYRING": {
    text: "No keyring on {device}",
    detail:
      "Verdikt keeps no secret here. Your flows can still read the ones your shell sets.",
  },
  "SECRET.FILE_OFFERED": {
    text: "No keyring on {device}",
    detail:
      "Secrets go to {file}, in plain text, readable by you only (0600). Anyone who can log in as you, or reads a backup of that folder, can read them.",
  },
  "SECRET.UNREADABLE": {
    text: "Verdikt could not read the secrets it keeps",
    detail: "A flow that needs one says so before launch and does not start.",
  },
  "SECRET.UNREADABLE_NOT_SAVED": {
    text: "Verdikt could not read the secrets it keeps, so it saved nothing.",
  },
  "SECRET.NOT_LOADED": { text: "Your secrets could not be loaded." },
} as const;

export type MessageCode =
  | ExceptionCode
  | PageCode
  | PickedUpCode
  | FlowCode
  | FlowFormCode
  | FlowStepCode
  | FlowRunCode
  | StorageCode
  | InsightsCode
  | DiagnosticsCode
  | SecretCode;

export type MessageValues = Readonly<Record<string, string>>;

type Filled<M> = { -readonly [K in keyof M]: string };

const EXCEPTION_MESSAGES = {
  "GENERIC.ARGUMENT_INVALID": { text: "Verdikt could not use that value." },
  "GENERIC.ARGUMENT_NOT_PROVIDED": {
    text: "Verdikt was missing a value it needs.",
  },
  "GENERIC.ARGUMENT_OUT_OF_RANGE": { text: "That value is out of range." },
  "GENERIC.VERSIONED_JSON_INVALID": {
    text: "Some saved data could not be read.",
  },
  "GENERIC.VERSIONED_JSON_FROM_NEWER_VERSION": {
    text: "Some saved data comes from a newer version of Verdikt.",
  },
  "TERMINAL.GONE": { text: "This terminal is no longer running." },
  "TERMINAL.LIMIT_REACHED": { text: "Too many terminals are open." },
  "SERVER.UNREACHABLE": {
    text: "Can't reach {server}.",
    detail:
      "Your work is saved on this device and syncs when the server is back.",
    action: "Retry",
  },
  "SERVER.APP_TOO_OLD": {
    text: "{server} needs a newer Verdikt. Update Verdikt, then try again.",
  },
  "SERVER.TOO_OLD": {
    text: "{server} runs a server too old for this Verdikt. An admin has to update it.",
  },
  "SERVER.SESSION_ENDED": {
    text: "You were signed out of {organisation}.",
    detail: "Verdikt is in solo mode. Your work is on this device.",
  },
  "SERVER.SIGN_IN_REFUSED": {
    text: "Wrong email or password for {server}. Your account has to exist on this server: if you have none, ask an admin for an access link.",
  },
  "SERVER.ADDRESS_INVALID": {
    text: "Enter your server's address, such as https://verdikt.your-company.com.",
  },
  "SERVER.KEYCHAIN_UNAVAILABLE": {
    text: "Verdikt can't keep your sign-in in the keychain, so it did not connect.",
    detail:
      "Unlock your keychain, or on Linux start a keyring such as GNOME Keyring or KWallet, then try again.",
  },
  "SERVER.TOO_MANY_ATTEMPTS": {
    text: "Too many attempts. Wait a moment, then try again.",
  },
  "SERVER.ACCESS_LINK_SPENT": { text: "This link no longer works." },
  "SERVER.EMAIL_TAKEN": {
    text: "{email} already has an account on {server}. Connect with it in Settings › Organization.",
  },
  "SERVER.EMAIL_REQUIRED": { text: "Enter your email." },
  "SERVER.NOT_ALLOWED": {
    text: "You can no longer do this in {organisation}.",
  },
  "SERVER.MEMBER_GONE": {
    text: "{name} is no longer a member of {organisation}.",
  },
  "SERVER.EMAIL_INVALID": { text: "This is not a valid email address." },
  "SERVER.SIGN_IN_FAILED": {
    text: "Something went wrong while signing in to {server}. Try again, or ask an admin to check the server.",
  },
  "SERVER.ORIGIN_TAKEN": {
    text: "{server} now answers for another organization. Disconnect it in Settings › Organization first.",
  },
  "STORAGE.CONFIRMATION_NEEDED": {
    text: "This change deletes something. Confirm it first.",
  },
  "STORAGE.POLICY_CHANGED": {
    text: "Someone changed this setting meanwhile. Check it, then try again.",
  },
  "GIT.MISSING": {
    text: "Git is not installed on this device.",
    detail:
      "Install git with your package manager, or the Xcode Command Line Tools on macOS, then try again.",
  },
  "GIT.TOO_OLD": {
    text: "The git on this device is too old.",
    detail: "Verdikt needs git 2.38 or later.",
  },
  "DATABASE.DISK_FULL": {
    text: "The disk is full, so Verdikt could not save.",
    detail: "Free some space, then try again.",
  },
  "REPO.NOT_A_REPOSITORY": {
    text: "That folder is not in a git repository.",
    detail: "Pick the folder of a repository, or a folder inside one.",
  },
  "REPO.GONE": {
    text: "Verdikt no longer knows that repository.",
    detail: "Add it again from the Repository menu.",
  },
  "CLAUDE_CODE.MISSING": {
    text: "Needs Claude Code, which is not installed on this device.",
  },
  "CLAUDE_CODE.MODEL_NOT_LISTED": {
    text: "Claude Code no longer offers this session's model.",
    detail: "Start a new session with another model.",
  },
  "SCRIPT.WORKTREE_NOT_READY": {
    text: "The worktree of this task is not ready yet.",
  },
  "PORT.NONE_FREE": {
    text: "No range of ports is left for this task.",
  },
  "SCRIPT.LAUNCH_NOT_PASSED": {
    text: "The shell of this task opens once launch has passed.",
  },
  "TASK.OFF": {
    text: "This task is off. Its worktree and branch are kept.",
  },
  "TASK.NOT_PERSONAL": {
    text: "This task already belongs to an organisation.",
  },
  "TASK.ORGANISATION_NOT_CONNECTED": {
    text: "This organisation is no longer connected.",
  },
  "SESSION.OFF": {
    text: "This session is off. Its conversation is kept.",
  },
  "SESSION.ALREADY_RUNNING": {
    text: "This session's Claude Code is still running.",
  },
  "SESSION.CONVERSATION_NOT_FOUND": {
    text: "Conversation not found",
    detail:
      "“{title}” cannot resume: Claude Code no longer has this conversation, and Verdikt has no copy of it to put back. The worktree, the branch and the documents of the task are untouched.",
  },
  "SESSION.TASK_ARCHIVED": {
    text: "This session's task is archived. Restore the task first.",
  },
  "SESSION.LOCK_NOT_READY": {
    text: "The worktree of this task is not ready yet.",
  },
  "SESSION.TASK_PUT_DOWN": {
    text: "This task is put down. Pick it up again from the Board first.",
  },
  "PROCESS.CWD_INVALID": {
    text: "This could not start: its folder is missing.",
  },
  "OPEN_IN.WORKTREE_NOT_READY": {
    text: "The worktree of this task is not ready yet.",
  },
  "OPEN_IN.FOLDER_MISSING": {
    text: "The folder of this task is missing.",
  },
  "OPEN_IN.APP_MISSING": {
    text: "Could not open in {name}",
    detail: "It was not found on this device.",
  },
  "OPEN_IN.COMMAND_FAILED": {
    text: "{name} stopped with an error",
    detail: "Check its command in Settings › Default editor.",
  },
  "DOCUMENT.NOT_DELETABLE": { text: "{file} can't be deleted" },
  "DOCUMENT.TASK_FOLDER_READ_ONLY": {
    text: "Couldn't delete {file}",
    detail: "The folder is read-only",
  },
  "DOCUMENT.TOO_LARGE_TO_SHOW": { text: "{file} is too large to show" },
  "DOCUMENT.NOT_DRAWN": { text: "{file} can't be shown here" },
  "COMMENT.THREAD_NOT_FOUND": {
    text: "This comment thread is no longer here.",
  },
  "COMMENT.DOCUMENT_REFUSED": {
    text: "Only .md files can be commented on",
  },
  "COMMENT.NOT_FOUND": { text: "This comment is no longer here." },
  "COMMENT.NOT_THE_AUTHOR": {
    text: "Only its author can change this comment.",
  },
  "COMMENT.ID_TAKEN": { text: "This comment could not be saved." },
  "EXPORT.FAILED": { text: "Couldn't export a copy of your work" },
  "EXPORT.NOT_FOUND": { text: "That export is no longer in Downloads" },
  "TEAM.DOCUMENT_UNAVAILABLE": {
    text: "This document can't be read right now.",
    detail: "It is not on this device yet. It opens once the server is back.",
  },
  "TEAM.MEMBER_TASK_GONE": {
    text: "This task is no longer shared with you.",
    detail: "It was archived or removed before you could pick it up.",
  },
  "TEAM.PICK_UP_REPO_UNKNOWN": {
    text: "Verdikt found no repository on this device that matches it.",
    detail: "Choose the repository to pick the task up in.",
  },
  "TEAM.NOT_PICKED_UP": { text: "This task is not picked up anymore." },
  "SESSION.MEMBER_TASK_GONE": {
    text: "Its member archived or removed this task, so no session of it can start.",
    detail: "Its sessions stay readable here.",
  },
  "TASK.PICKED_UP_WORKTREE_NOT_READY": {
    text: "The worktree of this task is not ready.",
    detail: "Pick it up again once it is.",
  },
  "FLOW.NOT_FOUND": { text: "This flow is no longer there." },
  "FLOW_START.NOT_TRUSTED": {
    text: "A script of this flow is not approved",
    detail: "Start the flow again to read it and approve it.",
  },
  "FLOW_START.MISSING": {
    text: "A command this flow requires is missing",
    detail:
      "Install what is missing where Claude finds it, then start the flow again.",
  },
  "FLOW_START.SECRETS": {
    text: "A secret this flow needs cannot be used",
    detail:
      "Add it, or unlock where it is kept, in Settings › Secrets, then start the flow again.",
  },
  "FLOW_START.REFUSED": {
    text: "This flow cannot start with what you typed",
    detail: "Type what it asks for after its name, then start it again.",
  },
  "FLOW.VALUE_REFUSED": {
    text: "This value cannot be recorded",
    detail:
      "The step could not record it either: its name or its size is not one a step output can have.",
  },
  "PROBLEM_REPORT.NOT_SENT": {
    text: "GitHub did not confirm the issue",
    detail:
      "It may have been created: check on GitHub before you send it again.",
  },
  "PROBLEM_REPORT.SEARCH_FAILED": {
    text: "Possible duplicates could not be searched on GitHub",
  },
  "PROBLEM_REPORT.GH_NOT_SIGNED_IN": {
    text: "The GitHub CLI is not signed in",
    detail: "Run gh auth login in a terminal, or finish in the browser.",
  },
} as const satisfies Record<ExceptionCode, Message>;

export const MESSAGES = {
  ...PAGE_MESSAGES,
  ...PICKED_UP_MESSAGES,
  ...FLOW_MESSAGES,
  ...FLOW_FORM_MESSAGES,
  ...FLOW_STEP_MESSAGES,
  ...FLOW_RUN_MESSAGES,
  ...STORAGE_MESSAGES,
  ...INSIGHTS_MESSAGES,
  ...DIAGNOSTICS_MESSAGES,
  ...SECRET_MESSAGES,
  ...EXCEPTION_MESSAGES,
} as const satisfies Record<MessageCode, Message>;

function fill(text: string, values: MessageValues): string {
  return text.replaceAll(
    /\{(\w+)\}/gu,
    (placeholder, name: string) => values[name] ?? placeholder,
  );
}

export function messageOf<C extends MessageCode>(
  code: C,
  values?: MessageValues,
): Filled<(typeof MESSAGES)[C]>;
export function messageOf(
  code: MessageCode,
  values: MessageValues = {},
): Message {
  const message: Message = MESSAGES[code];
  return {
    ...message,
    text: fill(message.text, values),
    ...(message.detail === undefined
      ? {}
      : { detail: fill(message.detail, values) }),
    ...(message.action === undefined
      ? {}
      : { action: fill(message.action, values) }),
  };
}
