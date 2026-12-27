import { exceptionCodeOf } from "@repo/sdk/electron-client";
import type { ExceptionCode } from "@repo/sdk/exception-codes";

import {
  AGENT_ACCOUNT_EXCEPTION_MESSAGES,
  AGENT_ACCOUNT_MESSAGES,
  type AgentAccountCode,
} from "~/lib/agent-account-messages";
import {
  FLOW_FORM_MESSAGES,
  type FlowFormCode,
} from "~/lib/flow-form-messages";
import { FLOW_MESSAGES, type FlowCode } from "~/lib/flow-messages";
import {
  FLOW_STEP_MESSAGES,
  type FlowStepCode,
} from "~/lib/flow-step-messages";
import {
  OTHER_MEMBER_MESSAGES,
  type OtherMemberCode,
} from "~/lib/other-member-messages";
import {
  type Message,
  PAGE_MESSAGES,
  type PageCode,
} from "~/lib/page-messages";
import { RUN_CODE_MESSAGES, type RunCodeCode } from "~/lib/run-code-messages";
import {
  RUN_PLACE_MESSAGES,
  type RunPlaceCode,
} from "~/lib/run-place-messages";
import { SECRET_MESSAGES, type SecretCode } from "~/lib/secret-messages";
import { SESSION_EXCEPTION_MESSAGES } from "~/lib/session-messages";
import {
  STEP_TEST_MESSAGES,
  type StepTestCode,
} from "~/lib/step-test-messages";
import { TOOL_MESSAGES, type ToolCode } from "~/lib/tool-messages";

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

export type MessageCode =
  | ExceptionCode
  | AgentAccountCode
  | OtherMemberCode
  | PageCode
  | PickedUpCode
  | FlowCode
  | FlowFormCode
  | FlowStepCode
  | FlowRunCode
  | RunPlaceCode
  | RunCodeCode
  | StepTestCode
  | StorageCode
  | InsightsCode
  | DiagnosticsCode
  | SecretCode
  | ToolCode;

export type MessageValues = Readonly<Record<string, string>>;

type Filled<M> = { -readonly [K in keyof M]: string };

const EXCEPTION_MESSAGES = {
  ...SESSION_EXCEPTION_MESSAGES,
  ...AGENT_ACCOUNT_EXCEPTION_MESSAGES,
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
  "SERVER.OTHER_MEMBER": {
    text: "{Device} holds {name}'s work in {organisation}. Sign in as {email}, or {action} first.",
    action: "remove {organisation} from {device}",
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
  "REPO.BRANCH_GONE": {
    text: "The branch this repository starts from no longer exists.",
    detail: "Pick another branch under Start from.",
  },
  "REPO.GONE": {
    text: "Verdikt no longer knows that repository.",
    detail: "Add it again from the Repository menu.",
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
  "CHECKPOINT.CODE_STAYS": {
    text: "The files of this task cannot change now",
    detail: "{reason}",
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
  "TASK.FOLDER_MISSING": {
    text: "This task's folder is missing, and its documents may only be on the server. Restore the folder, then move it.",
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
    detail: "Check its command in Settings › Open in.",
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
  "TOOL.CALL_NOT_FOUND": { text: "This run of the tool is no longer kept." },
  "EXPORT.FAILED": { text: "Couldn't export a copy of your work" },
  "EXPORT.NOT_FOUND": { text: "That export is no longer in Downloads" },
  "TEAM.DOCUMENT_UNAVAILABLE": {
    text: "This document can't be read right now.",
    detail: "It is not on this device yet. It opens once the server is back.",
  },
  "TEAM.MEMBER_TASK_GONE": {
    text: "This task is no longer shared with you.",
    detail: "It was archived or removed before your session could start.",
  },
  "TEAM.PICK_UP_REPO_UNKNOWN": {
    text: "The repository of this task is not on this device.",
    detail: "Choose the repository to run in.",
  },
  "TEAM.NOT_PICKED_UP": { text: "This task is not in your sidebar anymore." },
  "TASK.PICKED_UP_WORKTREE_NOT_READY": {
    text: "The worktree of this task is not ready.",
    detail: "Start the session again once it is.",
  },
  "FLOW.NOT_FOUND": { text: "This flow is no longer there." },
  "FLOW_START.NOT_TRUSTED": {
    text: "A script of this flow is not approved",
    detail: "Start the flow again to read it and approve it.",
  },
  "FLOW_START.SCRIPT_GONE": {
    text: "The task's branch does not have {scripts}",
    detail: "Bring it in from the base branch, then start the flow again.",
  },
  "FLOW_START.SCRIPT_UNREADABLE": {
    text: "Verdikt cannot read {scripts}",
    detail:
      "A script is a regular UTF-8 file of at most 256 KiB, and a file an MCP server runs one of at most 128 MiB. Fix it, then start the flow again.",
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
  "FLOW_START.SIGN_IN": {
    text: "An MCP server this flow uses is not signed in",
    detail: "Sign in to it, then start the flow again.",
  },
  "FLOW_START.REFUSED": {
    text: "This flow cannot start as it is",
    detail: "Settle what stops it, then start it again.",
  },
  "FLOW.VALUE_REFUSED": {
    text: "This value cannot be recorded",
    detail:
      "The step could not record it either: its name or its size is not one a step output can have.",
  },
  "FLOW.RUN_STALE": {
    text: "This flow moved on meanwhile",
    detail: "Look at where it stands now, then try again.",
  },
  "FLOW.STEP_ENDED_WELL": {
    text: "This step ended well",
    detail:
      "The flow is paused after it. Resume the flow, or restart it from this step to play it again.",
  },
  "FLOW.STEP_IN_CONFLICT": {
    text: "This merge still has a conflict to resolve",
    detail:
      "Resolve it in its session, leave the part out, or retry the step. You can also stop the flow.",
  },
  "FLOW.CHILD_RUN_OVER": {
    text: "A sub-flow that is over cannot run again on its own",
    detail:
      "Relaunch it from the main flow: open that flow and restart it from the step that runs this sub-flow.",
  },
  "FLOW.WORKTREE_NOT_BACK": {
    text: "This task is still being restored",
    detail: "Its worktree is not back yet. Try again once it is.",
  },
  "FLOW.LOCAL_NOT_DISCARDED": {
    text: "Some local changes are still there",
    detail:
      "They changed since you looked, or Git could not put them back. Look at the files, then try again.",
  },
  "FLOW.NOT_DELETED": {
    text: "This flow cannot be deleted here",
    detail: "It is committed: delete its file in the repository.",
  },
  "FLOW.FILE_NOT_DELETED": {
    text: "This flow could not be deleted",
    detail: "Its file is still there. Try again in a moment.",
  },
  "FLOW.FILE_NOT_CREATED": {
    text: "This example could not be added",
    detail:
      "Verdikt could not write one of its files. Check the folder of the repository, then try again.",
  },
  "FLOW.FOLDER_NOT_MADE": {
    text: "Your flows folder could not be made",
    detail: "Verdikt writes your flows in ~/.verdikt/flows/.",
  },
  "FLOW.NAME_REFUSED": {
    text: "A flow cannot have this name",
    detail:
      "Use letters, digits, dots, dashes and underscores, starting with a letter or a digit.",
  },
  "FLOW.NAME_TAKEN": {
    text: "A flow already has this name here",
    detail: "Pick another name, or save it elsewhere.",
  },
  "FLOW_RUN.UNREADABLE": {
    text: "This flow run cannot be read",
    detail:
      "Its record on this Mac is damaged. The other runs of the task still open.",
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
  "TOOL.NOT_FOUND": TOOL_MESSAGES["TOOL.NOT_FOUND"],
  "TOOL.NAME_REFUSED": TOOL_MESSAGES["TOOL.NAME_REFUSED"],
  "TOOL.NAME_TAKEN": TOOL_MESSAGES["TOOL.NAME_TAKEN"],
  "TOOL.NOT_CREATED": TOOL_MESSAGES["TOOL.NOT_CREATED"],
  "TOOL.FOLDER_OUTSIDE": TOOL_MESSAGES["TOOL.FOLDER_OUTSIDE"],
  "TOOL.FILE_NOT_OPENED": TOOL_MESSAGES["TOOL.FILE_NOT_OPENED"],
  "TOOL.IN_LINKED_FOLDER": TOOL_MESSAGES["TOOL.IN_LINKED_FOLDER"],
  "TOOL.NOT_DELETED": TOOL_MESSAGES["TOOL.NOT_DELETED"],
} as const satisfies Record<ExceptionCode, Message>;

export const MESSAGES = {
  ...PAGE_MESSAGES,
  ...AGENT_ACCOUNT_MESSAGES,
  ...PICKED_UP_MESSAGES,
  ...FLOW_MESSAGES,
  ...FLOW_FORM_MESSAGES,
  ...FLOW_STEP_MESSAGES,
  ...FLOW_RUN_MESSAGES,
  ...RUN_PLACE_MESSAGES,
  ...RUN_CODE_MESSAGES,
  ...STEP_TEST_MESSAGES,
  ...STORAGE_MESSAGES,
  ...INSIGHTS_MESSAGES,
  ...DIAGNOSTICS_MESSAGES,
  ...SECRET_MESSAGES,
  ...TOOL_MESSAGES,
  ...OTHER_MEMBER_MESSAGES,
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

export function failureCodeOf(error: unknown): MessageCode {
  const code = exceptionCodeOf(error);
  if (code === "SERVER.UNREACHABLE") {
    return "CONNECT.UNREACHABLE";
  }
  return code === null || code === "SERVER.OTHER_MEMBER" ? "UNEXPECTED" : code;
}
