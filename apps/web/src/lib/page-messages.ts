import { getDesktopBridge } from "@repo/sdk/electron-client";

import { ARCHIVE_MESSAGES, type ArchiveCode } from "~/lib/archive-messages";
import { DOC_LINK_MESSAGES, type DocLinkCode } from "~/lib/doc-link-messages";
import { FLOW_RUN_MESSAGES, type FlowRunCode } from "~/lib/flow-run-messages";
import {
  PROBLEM_REPORT_MESSAGES,
  type ProblemReportCode,
} from "~/lib/problem-report-messages";
import { READER_MESSAGES, type ReaderCode } from "~/lib/reader-messages";
import { REPO_MESSAGES, type RepoCode } from "~/lib/repo-messages";
import { SCRIPT_MESSAGES, type ScriptCode } from "~/lib/script-messages";
import {
  SESSION_NOTE_MESSAGES,
  type SessionNoteCode,
} from "~/lib/session-note-messages";
import { SYNC_MESSAGES, type SyncCode } from "~/lib/sync-messages";

export type Message = { text: string; detail?: string; action?: string };

export type PageCode =
  | ArchiveCode
  | FlowRunCode
  | ReaderCode
  | ProblemReportCode
  | ScriptCode
  | SessionNoteCode
  | RepoCode
  | SyncCode
  | "HOST.STARTING_SLOWLY"
  | "HOST.RECONNECTING"
  | "HOST.RESTARTING"
  | "HOST.STOPPED"
  | "CONNECT.UNREACHABLE"
  | "ACCESS_LINK.NOT_A_LINK"
  | "CONNECT.PASSWORD_REQUIRED"
  | "DEVICE.SIGNED_OUT"
  | "CHANGE.NOT_SAVED"
  | "TASKS.NOT_LOADED"
  | "TASK.NOT_CREATED"
  | "TASK.WORKTREE_FAILED"
  | "TASK.WORKTREE_FAILED_NAME"
  | "TASK.OFF_NAME"
  | "TASK.SESSION_FAILED"
  | "TASK.SESSION_FAILED_NAME"
  | "TASK.TURNED_OFF"
  | "TASK.TURNING_ON"
  | "PREFERENCES.LOADING"
  | "PREFERENCES.NOT_LOADED"
  | "WORKTREE.CREATING"
  | "WORKTREE.REPO_MISSING"
  | "WORKTREE.BASE_MISSING"
  | "WORKTREE.BRANCH_UNAVAILABLE"
  | "WORKTREE.PATH_TAKEN"
  | "WORKTREE.TIMED_OUT"
  | "WORKTREE.INTERRUPTED"
  | "WORKTREE.NOT_CREATED"
  | "TERMINAL.NOT_OPENED"
  | "TERMINAL.LOST"
  | "TERMINAL.NOT_RESIZED"
  | "PAGE.NOT_LOADED"
  | "AGENTS.CANNOT_START"
  | "AGENTS.CHOOSE_ANOTHER"
  | "AGENTS.FLOW_RUNS_WITH"
  | "FLOWS.MODEL_OF_ANOTHER_AGENT"
  | "AGENTS.LOOKING"
  | "AGENTS.LOOKING_FOR_ONE"
  | "AGENTS.MISSING"
  | "AGENTS.NO_PICKED_UP_TASK"
  | "AGENTS.NONE_INSTALLED"
  | "AGENTS.NONE_WRITES"
  | "AGENTS.NOT_FOUND"
  | "AGENTS.NOT_INSTALLED"
  | "AGENTS.NOT_LOOKED"
  | "AGENTS.SIGNED_IN"
  | "AGENTS.SIGNED_OUT"
  | "AGENTS.NOT_ON_THIS_DEVICE"
  | "RELEASE.NEWER"
  | "RELEASE.DOWNLOADED"
  | "RELEASE.OUTSIDE_APPLICATIONS"
  | "RELEASE.DOWNLOADING"
  | "RELEASE.CHECKING"
  | "RELEASE.CURRENT"
  | "RELEASE.UNREAD"
  | "RELEASE.UNCHECKED"
  | "RELEASE.DAILY"
  | "INSTALL_COMMAND.COPIED"
  | "CUSTOM_COMMAND.REMOVED"
  | "ACCESS_LINK.INVITATION_USED"
  | "ACCESS_LINK.RESET_USED"
  | "ACCESS_LINK.INVITATION_EXPIRED"
  | "ACCESS_LINK.RESET_EXPIRED"
  | "ACCESS_LINK.UNKNOWN"
  | "ACCESS_LINK.STILL_WORKS"
  | "ACCESS_LINK.NOT_OPENED"
  | "INVITATION.COPIED"
  | "RESET_LINK.COPIED"
  | "MEMBER.REMOVED"
  | "MEMBER.REMOVED_NO_DEVICE"
  | "SYNC.UPLOADED"
  | "SYNC.RESTORED"
  | "SYNC.DISCONNECTED"
  | "TASK.MOVED"
  | "TASK.MOVED_TO_PERSONAL"
  | "TASK.MOVED_OUT_OF_REACH"
  | "TASK.MOVED_WHILE_PAUSED"
  | "EXPORT.DONE"
  | "MEMBERS.LOADING"
  | "MEMBERS.NOT_LOADED"
  | "DEVICES.LOADING"
  | "DEVICES.NOT_LOADED"
  | "CONVERSATIONS.COPIED_TO_SERVER"
  | "CONNECT.COPIES_CONVERSATIONS"
  | "ACCESS_LINK.NOT_COPIED"
  | "ACCESS_LINK.NOT_REVOKED"
  | "SHARING.APP_TOO_OLD"
  | "SHARING.SERVER_TOO_OLD"
  | "SHARING.NEEDS_SERVER_APP"
  | "SHARING.NEEDS_SERVER_SERVER"
  | "SHARING.NEEDS_SERVER_MEMBER_APP"
  | "SHARING.NEEDS_SERVER_MEMBER_SERVER"
  | "DROP.NO_PATH"
  | "UNEXPECTED"
  | "SHELL.SIGNALED"
  | "SHELL.EXITED"
  | "SHELL.ENDED"
  | "TASK.BRANCH_COPIED"
  | "TASK.BRANCH_NOT_COPIED"
  | "OPEN_IN.FILE_NOT_FOUND"
  | "DOCUMENTS.NOT_LOADED"
  | "SESSION.NOT_RESUMED"
  | "SESSION.WAKING"
  | "SESSION.FAILED"
  | "SESSION.NOT_CREATED"
  | "SESSION.TASK_OFF"
  | "SESSION.HOOKS_OFF"
  | "SESSION.NO_STATUS"
  | "SESSION.SILENT"
  | "SESSIONS.TASK_OFF"
  | "MODELS.NOT_LOADED"
  | "PROMPT.TOO_LONG"
  | "FILES.NOT_LOADED"
  | "LABELS.NOT_LOADED"
  | "AGENT_INSTRUCTION.NOT_LOADED"
  | "SESSION_ADDITIONS.NOT_LOADED"
  | "COMMENT.RESOLVED"
  | "COMMENT.DELETED"
  | "COMMENTS.COPIED"
  | "COMMENTS.NOT_COPIED"
  | DocLinkCode;

export const PAGE_MESSAGES = {
  "HOST.STARTING_SLOWLY": {
    text: "Verdikt is taking longer than usual to start…",
  },
  "HOST.RECONNECTING": { text: "Reconnecting…" },
  "HOST.RESTARTING": { text: "Restarting…" },
  "HOST.STOPPED": {
    text: "Verdikt stopped unexpectedly several times.",
    detail: "Your agents keep their conversations.",
    action: "Restart",
  },
  "CONNECT.UNREACHABLE": {
    text: "Can't reach {server}. Check the address and your network, then try again.",
  },
  "ACCESS_LINK.NOT_A_LINK": {
    text: "This is not a Verdikt link. It looks like https://verdikt.your-company.com/invite/…",
  },
  "CONNECT.PASSWORD_REQUIRED": { text: "Enter your password." },
  "DEVICE.SIGNED_OUT": { text: "Signed out of {device}" },
  "INVITATION.COPIED": {
    text: "Invitation link copied",
    detail: "It works once: send it to the person you invite.",
  },
  "RESET_LINK.COPIED": {
    text: "Reset link copied",
    detail: "Send it to {name}. Their old password no longer works.",
  },
  "MEMBER.REMOVED": {
    text: "{name} removed",
    detail: "Signed out of {devices} at once.",
  },
  "MEMBER.REMOVED_NO_DEVICE": {
    text: "{name} removed",
    detail: "They were not signed in on any device.",
  },
  "SYNC.UPLOADED": {
    text: "Everything is on the server",
    detail: "{tasks} and {documents} shared with {organisation}",
  },
  "SYNC.RESTORED": {
    text: "{organisation} was restored from a backup",
    detail:
      "This device sent its work again. A colleague's recent work may be missing until they open Verdikt.",
  },
  "SYNC.DISCONNECTED": {
    text: "Disconnected",
    detail: "Your tasks are back in Personal, on this device.",
  },
  "TASK.MOVED": {
    text: "Moved to {organisation}",
    action: "Open",
  },
  "TASK.MOVED_TO_PERSONAL": {
    text: "Moved to Personal",
    action: "Open",
  },
  "TASK.MOVED_OUT_OF_REACH": {
    text: "Moved to Personal",
    detail: "Your team still sees it until the server can be reached.",
    action: "Open",
  },
  "TASK.MOVED_WHILE_PAUSED": {
    text: "Moved to Personal",
    detail: "Your team still sees it until sharing resumes.",
    action: "Open",
  },
  "EXPORT.DONE": {
    text: "Exported a copy of your work",
    detail: "{file}",
    action:
      getDesktopBridge()?.platform === "darwin"
        ? "Show in Finder"
        : "Show in folder",
  },
  "MEMBERS.LOADING": { text: "Loading members…" },
  "MEMBERS.NOT_LOADED": {
    text: "Members could not be loaded. Verdikt tries again when you come back to this window.",
  },
  "DEVICES.LOADING": { text: "Loading your devices…" },
  "DEVICES.NOT_LOADED": { text: "Your devices could not be loaded." },
  "CONVERSATIONS.COPIED_TO_SERVER": {
    text: "Your conversations are copied to the server and shown to no other member. They hold what your agents read and ran. No other code or terminal output leaves this device.",
  },
  "CONNECT.COPIES_CONVERSATIONS": {
    text: "The conversations of the organization's tasks are copied to its server, unless it turned the copy off. No other member sees them.",
  },
  "ACCESS_LINK.NOT_COPIED": {
    text: "Couldn't copy the link",
    detail: "Select it in the box and copy it yourself.",
  },
  "ACCESS_LINK.NOT_REVOKED": {
    text: "Couldn't cancel the link",
    detail: "It still works once, until it expires.",
  },
  "CHANGE.NOT_SAVED": {
    text: "Couldn't save your change",
    detail: "Try again in a moment.",
    action: "Try again",
  },
  "TASKS.NOT_LOADED": { text: "Tasks could not be loaded." },
  "TASK.NOT_CREATED": {
    text: "The task could not be created.",
    detail: "Your prompt is still there. Try again in a moment.",
  },
  "TASK.WORKTREE_FAILED": {
    text: "The worktree of this task could not be created",
  },
  "TASK.WORKTREE_FAILED_NAME": { text: "{title}, worktree failed" },
  "TASK.OFF_NAME": { text: "{title}, off" },
  "TASK.SESSION_FAILED": { text: "A session of this task failed" },
  "TASK.SESSION_FAILED_NAME": { text: "Session failed" },
  "TASK.TURNED_OFF": {
    text: "Task turned off. Worktree and branch are kept.",
  },
  "TASK.TURNING_ON": { text: "Turning on…" },
  "PREFERENCES.LOADING": { text: "Loading…" },
  "PREFERENCES.NOT_LOADED": {
    text: "Could not be loaded",
    action: "Try again",
  },
  "WORKTREE.CREATING": { text: "Creating the worktree…" },
  "WORKTREE.REPO_MISSING": {
    text: "The repository is no longer where Verdikt found it.",
  },
  "WORKTREE.BASE_MISSING": {
    text: "The repository has no branch to start the worktree from.",
  },
  "WORKTREE.BRANCH_UNAVAILABLE": {
    text: "Git refused the branch this task would work on.",
  },
  "WORKTREE.PATH_TAKEN": {
    text: "Something already sits where the worktree would go.",
  },
  "WORKTREE.TIMED_OUT": { text: "Git took too long to create the worktree." },
  "WORKTREE.INTERRUPTED": {
    text: "Verdikt stopped while it created the worktree.",
  },
  "WORKTREE.NOT_CREATED": { text: "The worktree could not be created." },
  "TERMINAL.NOT_OPENED": { text: "The terminal could not open." },
  "TERMINAL.LOST": { text: "The terminal was lost." },
  "TERMINAL.NOT_RESIZED": {
    text: "The terminal could not take the window's size.",
    detail: "Resize the window to try again.",
  },
  "PAGE.NOT_LOADED": {
    text: "This page could not load",
    detail: "Verdikt could not load this page. Try again in a moment.",
    action: "Try again",
  },
  "AGENTS.CANNOT_START": { text: "Can't start here" },
  "AGENTS.CHOOSE_ANOTHER": { text: "Choose another agent." },
  "AGENTS.FLOW_RUNS_WITH": {
    text: "This flow runs with {agent}. Its steps can name another agent.",
  },
  "FLOWS.MODEL_OF_ANOTHER_AGENT": {
    text: "This flow asks for {models}, which {agent} does not have. It runs with {used} instead.",
  },
  "AGENTS.NO_PICKED_UP_TASK": {
    text: "{agent} can't work in a picked-up task.",
  },
  "AGENTS.LOOKING": {
    text: "Looking for your coding agents…",
    detail: "In your PATH and the usual install folders",
  },
  "AGENTS.LOOKING_FOR_ONE": { text: "Looking for {agent}…" },
  "AGENTS.MISSING": {
    text: "Needs {agent}, which is not installed on this device.",
  },
  "AGENTS.NONE_INSTALLED": {
    text: "Needs a coding agent, and none is installed on this device.",
  },
  "AGENTS.NONE_WRITES": {
    text: "No agent of this device can write flows and tools.",
  },
  "AGENTS.NOT_FOUND": {
    text: "No coding agent found",
    detail: "You can read and comment.",
    action: "Install one",
  },
  "AGENTS.NOT_INSTALLED": {
    text: "{agent} is not installed",
    detail: "Verdikt drives the real {command}, with your own subscription.",
  },
  "AGENTS.SIGNED_IN": { text: "Signed in" },
  "AGENTS.SIGNED_OUT": { text: "Signed out. In a terminal, run" },
  "AGENTS.NOT_LOOKED": {
    text: "Verdikt could not look for {agent}.",
    action: "Check again",
  },
  "AGENTS.NOT_ON_THIS_DEVICE": { text: "Not found on this device" },
  "RELEASE.NEWER": { text: "Verdikt {version} is out", action: "View release" },
  "RELEASE.DOWNLOADED": {
    text: "Verdikt {version} is ready",
    action: "Restart to update",
  },
  "RELEASE.OUTSIDE_APPLICATIONS": {
    text: "Verdikt {version} is out",
    detail: "Move Verdikt to Applications to update automatically.",
    action: "Move to Applications",
  },
  "RELEASE.DOWNLOADING": { text: "Downloading Verdikt {version}…" },
  "RELEASE.CHECKING": { text: "Looking for a newer release…" },
  "RELEASE.CURRENT": { text: "Verdikt is up to date." },
  "RELEASE.UNREAD": {
    text: "The releases on GitHub could not be read. Check again later.",
  },
  "RELEASE.UNCHECKED": { text: "This build does not look for updates." },
  "RELEASE.DAILY": { text: "Verdikt looks for a newer release once a day." },
  "INSTALL_COMMAND.COPIED": { text: "Install command copied" },
  "CUSTOM_COMMAND.REMOVED": { text: "Custom command removed", action: "Undo" },
  "ACCESS_LINK.INVITATION_USED": {
    text: "This invitation was already used",
    detail:
      "An invitation link works once. Ask an admin of {organisation} for a new one. If you already created your password, connect with it in Settings › Organizations.",
  },
  "ACCESS_LINK.RESET_USED": {
    text: "This reset link was already used",
    detail:
      "A reset link works once. If you already chose your new password, connect with it in Settings › Organizations. Otherwise ask an admin of {organisation} for a new link.",
  },
  "ACCESS_LINK.INVITATION_EXPIRED": {
    text: "This invitation no longer works",
    detail:
      "It expired or was cancelled. Ask an admin of {organisation} for a new one.",
  },
  "ACCESS_LINK.RESET_EXPIRED": {
    text: "This reset link no longer works",
    detail:
      "It expired or was cancelled. Ask an admin of {organisation} for a new one.",
  },
  "ACCESS_LINK.UNKNOWN": {
    text: "This link doesn't work",
    detail: "{server} doesn't know this link. Ask an admin for a new one.",
  },
  "ACCESS_LINK.STILL_WORKS": {
    text: "Check your network, then try again. The link still works.",
    action: "Try again",
  },
  "ACCESS_LINK.NOT_OPENED": {
    text: "Can't open this link",
    action: "Try again",
  },
  "SHARING.APP_TOO_OLD": {
    text: "Update Verdikt to {needed} or later to sync with {organisation}.",
    detail:
      "This version, {version}, no longer talks to its server. Sharing is paused; you keep working on this device.",
    action: "Get {needed}",
  },
  "SHARING.SERVER_TOO_OLD": {
    text: "{organisation}'s server needs an update to {needed} or later.",
    detail:
      "It runs {version}, which this Verdikt no longer talks to. Sharing is paused; you keep working on this device.",
    action: "Update guide",
  },
  "SHARING.NEEDS_SERVER_APP": {
    text: "It needs {organisation}'s server, and this version of Verdikt can no longer talk to it.",
    detail:
      "Your own tasks, documents and comments keep working on this device. The banner above says which version to get.",
  },
  "SHARING.NEEDS_SERVER_SERVER": {
    text: "It needs {organisation}'s server, and that server is too old for this Verdikt.",
    detail:
      "Your own tasks, documents and comments keep working on this device. The banner above says which version to get.",
  },
  "SHARING.NEEDS_SERVER_MEMBER_APP": {
    text: "It needs {organisation}'s server, and this version of Verdikt can no longer talk to it.",
    detail:
      "Your colleagues' documents come from the server. Your own tasks keep working on this device. The banner above says which version to get.",
  },
  "SHARING.NEEDS_SERVER_MEMBER_SERVER": {
    text: "It needs {organisation}'s server, and that server is too old for this Verdikt.",
    detail:
      "Your colleagues' documents come from the server. Your own tasks keep working on this device. The banner above says which version to get.",
  },
  "DROP.NO_PATH": { text: "That item has no path on this device." },
  UNEXPECTED: { text: "Something went wrong" },
  "SHELL.SIGNALED": { text: "The shell was stopped by a signal." },
  "SHELL.EXITED": { text: "The shell exited with code {code}." },
  "SHELL.ENDED": { text: "The shell ended." },
  "TASK.BRANCH_COPIED": { text: "Branch name copied" },
  "TASK.BRANCH_NOT_COPIED": { text: "Couldn't copy the branch name" },
  "OPEN_IN.FILE_NOT_FOUND": { text: "{path} is not in this task" },
  "DOCUMENTS.NOT_LOADED": { text: "Documents could not be loaded." },
  "SESSION.NOT_RESUMED": { text: "The session could not be resumed." },
  "SESSION.WAKING": { text: "Waking…" },
  "SESSION.FAILED": {
    text: "{agent} stopped with an error, so this session is off. Its conversation is kept.",
  },
  "SESSION.NOT_CREATED": {
    text: "The session could not be created.",
    detail: "Your prompt is still there. Try again in a moment.",
  },
  "SESSION.TASK_OFF": {
    text: "This task is off. Launching turns it back on: {script}, then the agent.",
  },
  "SESSION.NO_STATUS": { text: "No status" },
  "SESSION.SILENT": {
    text: "{agent} did not accept the hooks that tell Verdikt what it is doing.",
    detail: "Its session works as usual, but its status is not known.",
  },
  "SESSION.HOOKS_OFF": {
    text: "No status: hooks are off in {agent}.",
    detail:
      "Remove disableAllHooks from its settings, then resume the session.",
  },
  "SESSIONS.TASK_OFF": { text: "A new session turns the task back on." },
  "MODELS.NOT_LOADED": {
    text: "Models could not be loaded",
    action: "Load the models again",
  },
  "PROMPT.TOO_LONG": {
    text: "This prompt is too long to start an agent with.",
    detail: "Keep it under {limit} characters, or put the rest in a file.",
  },
  "FILES.NOT_LOADED": { text: "Files could not be loaded." },
  "LABELS.NOT_LOADED": { text: "Labels could not be loaded." },
  "AGENT_INSTRUCTION.NOT_LOADED": { text: "The text could not be loaded." },
  "SESSION_ADDITIONS.NOT_LOADED": {
    text: "The additions could not be loaded.",
  },
  "COMMENT.RESOLVED": {
    text: "Thread resolved",
    action: "Undo",
  },
  "COMMENT.DELETED": {
    text: "Comment deleted",
  },
  "COMMENTS.COPIED": {
    text: "Copied for your agent",
    detail: "Paste it into your agent's prompt.",
  },
  "COMMENTS.NOT_COPIED": { text: "Couldn't copy the comments" },
  ...DOC_LINK_MESSAGES,
  ...ARCHIVE_MESSAGES,
  ...FLOW_RUN_MESSAGES,
  ...READER_MESSAGES,
  ...PROBLEM_REPORT_MESSAGES,
  ...SCRIPT_MESSAGES,
  ...SESSION_NOTE_MESSAGES,
  ...REPO_MESSAGES,
  ...SYNC_MESSAGES,
} as const satisfies Record<PageCode, Message>;
