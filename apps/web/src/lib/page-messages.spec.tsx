import { expect, it } from "vitest";

import { PAGE_MESSAGES, type PageCode } from "~/lib/page-messages";

const codes = Object.keys(PAGE_MESSAGES) as PageCode[];

it.each(codes)("gives the page code %s a text", (code) => {
  expect(PAGE_MESSAGES[code].text.trim()).not.toBe("");
});

it("says a prompt is too long and where the limit is", () => {
  expect(PAGE_MESSAGES["PROMPT.TOO_LONG"]).toEqual({
    text: "This prompt is too long to start Claude Code with.",
    detail: "Keep it under {limit} characters, or put the rest in a file.",
  });
});

it("says a session could not be resumed", () => {
  expect(PAGE_MESSAGES["SESSION.NOT_RESUMED"].text).toBe(
    "The session could not be resumed.",
  );
});

it("says why a document shows its source instead of rendering", () => {
  expect(PAGE_MESSAGES["READER.TOO_LARGE"]).toEqual({
    text: "This document is too large to render. Showing its source.",
  });
  expect(PAGE_MESSAGES["READER.NOT_RENDERED"]).toEqual({
    text: "This document could not be rendered. Showing its source.",
  });
});

it("says a code block was copied", () => {
  expect(PAGE_MESSAGES["READER.CODE_COPIED"]).toEqual({ text: "Code copied" });
  expect(PAGE_MESSAGES["READER.CODE_NOT_COPIED"]).toEqual({
    text: "Couldn't copy the code",
    detail: "Select it in the block and copy it yourself.",
  });
});

it("says why an open tab shows no file", () => {
  expect(PAGE_MESSAGES["READER.NOT_IN_TASK"]).toEqual({
    text: "{file} is not in this task",
  });
  expect(PAGE_MESSAGES["READER.CANNOT_SHOW"]).toEqual({
    text: "{file} cannot be shown here",
  });
});

it("says why a diagram could not be drawn", () => {
  expect(PAGE_MESSAGES["READER.DIAGRAM_NOT_DRAWN"]).toEqual({
    text: "This diagram could not be drawn.",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_LOADS_URL"]).toEqual({
    text: "A diagram cannot load anything from a URL.",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_TOO_LARGE"]).toEqual({
    text: "Its source is too large to draw.",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_ENGINE_NOT_LOADED"]).toEqual({
    text: "Verdikt could not load its diagram engine.",
  });
});

it("says where and how mermaid stopped reading a diagram", () => {
  expect(PAGE_MESSAGES["READER.DIAGRAM_AT_LINE"]).toEqual({
    text: "Line {line}:",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_UNEXPECTED"]).toEqual({
    text: "Unexpected {text}.",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_ENDS_EARLY"]).toEqual({
    text: "The diagram ends too early.",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_LINE_ENDS_EARLY"]).toEqual({
    text: "The line ends too early.",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_UNRECOGNISED"]).toEqual({
    text: "Unrecognised text.",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_EMPTY"]).toEqual({
    text: "The diagram is empty.",
  });
  expect(PAGE_MESSAGES["READER.DIAGRAM_UNKNOWN_TYPE"]).toEqual({
    text: "Unknown diagram type {type}.",
  });
});

it("says the files of the task could not be loaded", () => {
  expect(PAGE_MESSAGES["FILES.NOT_LOADED"]).toEqual({
    text: "Files could not be loaded.",
  });
});

it("says the files agents read in a repo could not be read", () => {
  expect(PAGE_MESSAGES["AGENT_FILES.NOT_LOADED"]).toEqual({
    text: "The files of this repo could not be read.",
  });
});

it("says the additions of each type of session could not be loaded", () => {
  expect(PAGE_MESSAGES["SESSION_ADDITIONS.NOT_LOADED"]).toEqual({
    text: "The additions could not be loaded.",
  });
});

it("says the text given to agents could not be loaded", () => {
  expect(PAGE_MESSAGES["AGENT_INSTRUCTION.NOT_LOADED"]).toEqual({
    text: "The text could not be loaded.",
  });
});

it("says a path is not in the task", () => {
  expect(PAGE_MESSAGES["OPEN_IN.FILE_NOT_FOUND"]).toEqual({
    text: "{path} is not in this task",
  });
});

it("says a task was archived with its branch kept, offers Undo, and says when its worktree could not be deleted", () => {
  expect(PAGE_MESSAGES["TASK.ARCHIVED"]).toEqual({
    text: "Task archived",
    detail: "{title} · the branch is kept",
    action: "Undo",
  });
  expect(PAGE_MESSAGES["TASK.ARCHIVE_INCOMPLETE"]).toEqual({
    text: "Task archived, but its worktree could not be deleted",
    detail: "Verdikt tries again at the next start.",
  });
});

it("says a session was archived, by its title, and offers Undo", () => {
  expect(PAGE_MESSAGES["SESSION.ARCHIVED"]).toEqual({
    text: "Session archived",
    detail: "{title}",
    action: "Undo",
  });
});

it("says a session was restored, and under which task", () => {
  expect(PAGE_MESSAGES["SESSION.RESTORED"]).toEqual({
    text: "Session restored",
    detail: "{title} · back under {task}",
  });
});

it("says a task was restored and where its worktree is back", () => {
  expect(PAGE_MESSAGES["TASK.RESTORED"]).toEqual({
    text: "Task restored",
    detail: "Worktree back at {path}",
  });
});

it("says a restore stopped and at which step", () => {
  expect(PAGE_MESSAGES["TASK.RESTORE_INCOMPLETE"]).toEqual({
    text: "The task could not be restored",
    detail: "It stopped at: {step}",
  });
});

it("says where the branch of a task being restored is checked out", () => {
  expect(PAGE_MESSAGES["RESTORE.BRANCH_ELSEWHERE"].text).toBe(
    "Its branch is checked out at {path}.",
  );
});

it("says the first upload is over, with what it shared and with whom", () => {
  expect(PAGE_MESSAGES["SYNC.UPLOADED"]).toEqual({
    text: "Everything is on the server",
    detail: "{tasks} and {documents} shared with {organisation}",
  });
});

it("says which task the server refused as another member's, where it stays, and offers a report", () => {
  expect(PAGE_MESSAGES["SYNC.REFUSED_ONE"]).toEqual({
    text: "{organisation} refused “{title}”",
    detail:
      "It belongs to another member on {server}, so it stays on this device only.",
    action: "Report a problem",
  });
});

it("counts the changes the server refused as another member's, where they stay, and offers a report", () => {
  expect(PAGE_MESSAGES["SYNC.REFUSED_MANY"]).toEqual({
    text: "{organisation} refused {changes}",
    detail:
      "They belong to another member on {server}, so they stay on this device only.",
    action: "Report a problem",
  });
});

it("says where a task moved, with an action that opens it there", () => {
  expect(PAGE_MESSAGES["TASK.MOVED"]).toEqual({
    text: "Moved to {organisation}",
    action: "Open",
  });
});

it("says a task moved to Personal, and that the team still sees it while the server has not heard of it", () => {
  expect(PAGE_MESSAGES["TASK.MOVED_TO_PERSONAL"]).toEqual({
    text: "Moved to Personal",
    action: "Open",
  });
  expect(PAGE_MESSAGES["TASK.MOVED_OUT_OF_REACH"]).toEqual({
    text: "Moved to Personal",
    detail: "Your team still sees it until the server can be reached.",
    action: "Open",
  });
  expect(PAGE_MESSAGES["TASK.MOVED_WHILE_PAUSED"]).toEqual({
    text: "Moved to Personal",
    detail: "Your team still sees it until sharing resumes.",
    action: "Open",
  });
});

it("says Disconnect brought the tasks back to Personal", () => {
  expect(PAGE_MESSAGES["SYNC.DISCONNECTED"]).toEqual({
    text: "Disconnected",
    detail: "Your tasks are back in Personal, on this device.",
  });
});

it("says an export was written, where, and offers to show it in Finder", () => {
  expect(PAGE_MESSAGES["EXPORT.DONE"]).toEqual({
    text: "Exported a copy of your work",
    detail: "{file}",
    action: "Show in folder",
  });
});
