import { getDesktopBridge } from "@repo/sdk/electron-client";

import { ARCHIVE_MESSAGES, type ArchiveCode } from "~/lib/archive-messages";
import { DOC_LINK_MESSAGES, type DocLinkCode } from "~/lib/doc-link-messages";

export type Message = { text: string; detail?: string; action?: string };

export type PageCode =
  | ArchiveCode
  | "HOST.STARTING_SLOWLY"
  | "HOST.RECONNECTING"
  | "HOST.RESTARTING"
  | "HOST.STOPPED"
  | "CONNECT.UNREACHABLE"
  | "DEVICE.SIGNED_OUT"
  | "CHANGE.NOT_SAVED"
  | "TASKS.NOT_LOADED"
  | "TASK.NOT_CREATED"
  | "TASK.WORKTREE_FAILED"
  | "TASK.WORKTREE_FAILED_NAME"
  | "TASK.OFF_NAME"
  | "TASK.PAUSED_NAME"
  | "TASK.SESSION_FAILED"
  | "TASK.SESSION_FAILED_NAME"
  | "TASK.TURNED_OFF"
  | "TASK.TURNING_ON"
  | "REPO.NOT_ADDED"
  | "REPOS.LOADING"
  | "REPOS.NOT_LOADED"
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
  | "CLAUDE_CODE.LOOKING"
  | "CLAUDE_CODE.NOT_LOOKED"
  | "CLAUDE_CODE.NOT_INSTALLED"
  | "CLAUDE_CODE.NOT_FOUND"
  | "CLAUDE_CODE.NOT_ON_THIS_MAC"
  | "RELEASE.NEWER"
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
  | "SYNC.DISCONNECTED"
  | "EXPORT.DONE"
  | "MEMBERS.LOADING"
  | "MEMBERS.NOT_LOADED"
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
  | "SCRIPT.NOT_LOADED"
  | "SCRIPT.WAITING"
  | "SCRIPT.LAUNCH_DECLINED"
  | "SCRIPT.TEARDOWN_DECLINED"
  | "SCRIPT.RUNNING"
  | "SCRIPT.LAUNCH_FAILED"
  | "SCRIPT.TEARDOWN_FAILED"
  | "SCRIPT.EXITED"
  | "SCRIPT.STOPPED_EARLY"
  | "SCRIPT.DROPPED"
  | "SCRIPT.SIGNALED"
  | "SCRIPT.NOT_STARTED"
  | "SCRIPT.UNREADABLE"
  | "SCRIPT.INTERRUPTED"
  | "SCRIPT.STOPPED"
  | "SCRIPT.NEVER_RAN"
  | "SCRIPT.PATH_SEEN"
  | "SCRIPT.TRUSTED_NOT_LOADED"
  | "SCRIPT.NOT_PREPARED"
  | "SHELL.SIGNALED"
  | "SHELL.EXITED"
  | "SHELL.ENDED"
  | "TASK.BRANCH_COPIED"
  | "TASK.BRANCH_NOT_COPIED"
  | "TEAM.CLONE_COMMAND_COPIED"
  | "TEAM.CLONE_COMMAND_NOT_COPIED"
  | "OPEN_IN.FILE_NOT_FOUND"
  | "DOCUMENTS.NOT_LOADED"
  | "SESSION.NOT_RESUMED"
  | "SESSION.WAKING"
  | "SESSION.FAILED"
  | "SESSION.NOT_CREATED"
  | "SESSION.TASK_OFF"
  | "SESSION.HOOKS_OFF"
  | "SESSION.NO_STATUS"
  | "SESSIONS.TASK_OFF"
  | "MODELS.NOT_LOADED"
  | "PROMPT.TOO_LONG"
  | "READER.TOO_LARGE"
  | "READER.NOT_RENDERED"
  | "READER.CODE_COPIED"
  | "READER.CODE_NOT_COPIED"
  | "READER.NOT_IN_TASK"
  | "READER.CANNOT_SHOW"
  | "READER.MEMBER_DOCUMENT_UNAVAILABLE"
  | "READER.DIAGRAM_NOT_DRAWN"
  | "READER.DIAGRAM_LOADS_URL"
  | "READER.DIAGRAM_TOO_LARGE"
  | "READER.DIAGRAM_ENGINE_NOT_LOADED"
  | "READER.DIAGRAM_AT_LINE"
  | "READER.DIAGRAM_UNEXPECTED"
  | "READER.DIAGRAM_ENDS_EARLY"
  | "READER.DIAGRAM_LINE_ENDS_EARLY"
  | "READER.DIAGRAM_UNRECOGNISED"
  | "READER.DIAGRAM_EMPTY"
  | "READER.DIAGRAM_UNKNOWN_TYPE"
  | "FILES.NOT_LOADED"
  | "AGENT_INSTRUCTION.NOT_LOADED"
  | "DOCUMENT.ADDED"
  | "COMMENT.RESOLVED"
  | "COMMENT.DELETED"
  | "COMMENTS.COPIED"
  | "COMMENTS.NOT_COPIED"
  | DocLinkCode;

const SCRIPT_DECLINED_DETAIL =
  "You chose not to run {file}. Nothing ran. The worktree is ready at {worktree}.";

const SCRIPT_FAILED_DETAIL =
  "Fix the script or what it needs, then run it again.";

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
  "SYNC.DISCONNECTED": {
    text: "Disconnected",
    detail: "Verdikt is in solo mode. Your work is on this device.",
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
  "TASK.PAUSED_NAME": { text: "{title}, paused" },
  "TASK.SESSION_FAILED": { text: "A session of this task failed" },
  "TASK.SESSION_FAILED_NAME": { text: "Session failed" },
  "TASK.TURNED_OFF": {
    text: "Task turned off. Worktree and branch are kept.",
  },
  "TASK.TURNING_ON": { text: "Turning on…" },
  "REPO.NOT_ADDED": { text: "The repository could not be added." },
  "REPOS.LOADING": { text: "Loading repositories…" },
  "REPOS.NOT_LOADED": {
    text: "Repositories could not be loaded",
    action: "Try again",
  },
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
  "CLAUDE_CODE.LOOKING": {
    text: "Looking for Claude Code…",
    detail: "In your PATH and the usual install folders",
  },
  "CLAUDE_CODE.NOT_LOOKED": {
    text: "Verdikt could not look for Claude Code.",
    action: "Check again",
  },
  "CLAUDE_CODE.NOT_INSTALLED": {
    text: "Claude Code is not installed",
    detail: "Verdikt drives the real claude, with your own subscription.",
  },
  "CLAUDE_CODE.NOT_FOUND": {
    text: "Claude Code not found",
    detail: "You can read and comment.",
    action: "Install it",
  },
  "CLAUDE_CODE.NOT_ON_THIS_MAC": { text: "Not found on this device" },
  "RELEASE.NEWER": { text: "Verdikt {version} is out", action: "View release" },
  "INSTALL_COMMAND.COPIED": { text: "Install command copied" },
  "CUSTOM_COMMAND.REMOVED": { text: "Custom command removed", action: "Undo" },
  "ACCESS_LINK.INVITATION_USED": {
    text: "This invitation was already used",
    detail:
      "An invitation link works once. Ask an admin of {organisation} for a new one. If you already created your password, connect with it in Settings › Organization.",
  },
  "ACCESS_LINK.RESET_USED": {
    text: "This reset link was already used",
    detail:
      "A reset link works once. If you already chose your new password, connect with it in Settings › Organization. Otherwise ask an admin of {organisation} for a new link.",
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
  "SCRIPT.NOT_LOADED": { text: "The scripts of this task could not be read." },
  "SCRIPT.WAITING": {
    text: "Waiting for your decision on {file}",
    detail: "The worktree is ready. The script runs only once you trust it.",
  },
  "SCRIPT.LAUNCH_DECLINED": {
    text: "launch did not run, so the agent has not started",
    detail: SCRIPT_DECLINED_DETAIL,
  },
  "SCRIPT.TEARDOWN_DECLINED": {
    text: "teardown did not run",
    detail: SCRIPT_DECLINED_DETAIL,
  },
  "SCRIPT.RUNNING": {
    text: "Running {file}. The agent starts when it passes.",
  },
  "SCRIPT.LAUNCH_FAILED": {
    text: "launch failed, so the agent has not started.",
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
  },
  "SCRIPT.NOT_PREPARED": {
    text: "{file} could not be prepared to run",
  },
  "SHELL.SIGNALED": { text: "The shell was stopped by a signal." },
  "SHELL.EXITED": { text: "The shell exited with code {code}." },
  "SHELL.ENDED": { text: "The shell ended." },
  "TASK.BRANCH_COPIED": { text: "Branch name copied" },
  "TASK.BRANCH_NOT_COPIED": { text: "Couldn't copy the branch name" },
  "TEAM.CLONE_COMMAND_COPIED": { text: "Clone command copied" },
  "TEAM.CLONE_COMMAND_NOT_COPIED": {
    text: "Couldn't copy the clone command",
    detail: "Select it on the card and copy it yourself.",
  },
  "OPEN_IN.FILE_NOT_FOUND": { text: "{path} is not in this task" },
  "DOCUMENTS.NOT_LOADED": { text: "Documents could not be loaded." },
  "SESSION.NOT_RESUMED": { text: "The session could not be resumed." },
  "SESSION.WAKING": { text: "Waking…" },
  "SESSION.FAILED": {
    text: "Claude Code stopped with an error, so this session is off. Its conversation is kept.",
  },
  "SESSION.NOT_CREATED": {
    text: "The session could not be created.",
    detail: "Your prompt is still there. Try again in a moment.",
  },
  "SESSION.TASK_OFF": {
    text: "This task is off. Launching turns it back on: {script}, then Claude.",
  },
  "SESSION.NO_STATUS": { text: "No status" },
  "SESSION.HOOKS_OFF": {
    text: "No status: hooks are off in Claude Code.",
    detail:
      "Remove disableAllHooks from its settings, then resume the session.",
  },
  "SESSIONS.TASK_OFF": { text: "A new session turns the task back on." },
  "MODELS.NOT_LOADED": {
    text: "Models could not be loaded",
    action: "Load the models again",
  },
  "PROMPT.TOO_LONG": {
    text: "This prompt is too long to start Claude Code with.",
    detail: "Keep it under {limit} characters, or put the rest in a file.",
  },
  "READER.TOO_LARGE": {
    text: "This document is too large to render. Showing its source.",
  },
  "READER.NOT_RENDERED": {
    text: "This document could not be rendered. Showing its source.",
  },
  "READER.CODE_COPIED": { text: "Code copied" },
  "READER.CODE_NOT_COPIED": {
    text: "Couldn't copy the code",
    detail: "Select it in the block and copy it yourself.",
  },
  "READER.NOT_IN_TASK": { text: "{file} is not in this task" },
  "READER.CANNOT_SHOW": { text: "{file} cannot be shown here" },
  "READER.MEMBER_DOCUMENT_UNAVAILABLE": {
    text: "{file} is not on this device yet",
    detail:
      "It comes from your organisation's server, which cannot be reached right now.",
  },
  "READER.DIAGRAM_NOT_DRAWN": { text: "This diagram could not be drawn." },
  "READER.DIAGRAM_LOADS_URL": {
    text: "A diagram cannot load anything from a URL.",
  },
  "READER.DIAGRAM_TOO_LARGE": { text: "Its source is too large to draw." },
  "READER.DIAGRAM_ENGINE_NOT_LOADED": {
    text: "Verdikt could not load its diagram engine.",
  },
  "READER.DIAGRAM_AT_LINE": { text: "Line {line}:" },
  "READER.DIAGRAM_UNEXPECTED": { text: "Unexpected {text}." },
  "READER.DIAGRAM_ENDS_EARLY": { text: "The diagram ends too early." },
  "READER.DIAGRAM_LINE_ENDS_EARLY": { text: "The line ends too early." },
  "READER.DIAGRAM_UNRECOGNISED": { text: "Unrecognised text." },
  "READER.DIAGRAM_EMPTY": { text: "The diagram is empty." },
  "READER.DIAGRAM_UNKNOWN_TYPE": { text: "Unknown diagram type {type}." },
  "FILES.NOT_LOADED": { text: "Files could not be loaded." },
  "AGENT_INSTRUCTION.NOT_LOADED": { text: "The text could not be loaded." },
  "DOCUMENT.ADDED": {
    text: "Added to artifacts",
    detail: "{path} stays where it is",
    action: "Undo",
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
} as const satisfies Record<PageCode, Message>;
