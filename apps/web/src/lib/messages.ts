import type { ExceptionCode } from "@repo/sdk/exception-codes";

import {
  type Message,
  PAGE_MESSAGES,
  type PageCode,
} from "~/lib/page-messages";

export type { Message };

export type MessageCode = ExceptionCode | PageCode;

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
    detail: "Your work is saved on this Mac and syncs when the server is back.",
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
    detail: "Verdikt is in solo mode. Your work is on this Mac.",
  },
  "SERVER.SIGN_IN_REFUSED": { text: "Wrong email or password for {server}." },
  "SERVER.ADDRESS_INVALID": {
    text: "Enter your server's address, such as https://verdikt.your-company.com.",
  },
  "SERVER.KEYCHAIN_UNAVAILABLE": {
    text: "Verdikt can't keep your sign-in in the keychain, so it did not connect.",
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
  "GIT.MISSING": {
    text: "Git is not installed on this Mac.",
    detail: "Install the Xcode Command Line Tools, then try again.",
  },
  "GIT.TOO_OLD": {
    text: "The git on this Mac is too old.",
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
    text: "Needs Claude Code, which is not installed on this Mac.",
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
  "SESSION.WAITING_FOR_INPUT": {
    text: "This session is waiting for your answer.",
    detail: "Answer it in the session, then paste again.",
  },
  "SESSION.PASTE_NOT_READY": {
    text: "This session is not ready for a paste.",
    detail: "Open it, wait for Claude's prompt, then try again.",
  },
  "SESSION.PASTE_TOO_LONG": {
    text: "This text is too long to paste.",
    detail: "Paste fewer comments at a time.",
  },
  "SESSION.TASK_ARCHIVED": {
    text: "This session's task is archived. Restore the task first.",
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
    detail: "It was not found on this Mac.",
  },
  "OPEN_IN.COMMAND_FAILED": {
    text: "{name} stopped with an error",
    detail: "Check its command in Settings › Default editor.",
  },
  "DOCUMENT.KIND_REFUSED": {
    text: "Only .md and .html files can be artifacts",
  },
  "DOCUMENT.NOT_IN_TASK": { text: "{file} is not in this task" },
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
    detail: "It is not on this Mac yet. It opens once the server is back.",
  },
  "TEAM.MEMBER_TASK_GONE": {
    text: "This task is no longer shared with you.",
    detail: "It was archived or removed before you could pick it up.",
  },
  "TEAM.PICK_UP_REPO_UNKNOWN": {
    text: "Verdikt found no repository on this Mac that matches it.",
    detail: "Choose the repository to pick the task up in.",
  },
} as const satisfies Record<ExceptionCode, Message>;

export const MESSAGES = {
  ...PAGE_MESSAGES,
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
