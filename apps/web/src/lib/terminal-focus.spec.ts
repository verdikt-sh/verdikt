import { beforeEach, expect, it, vi } from "vitest";

import type * as TerminalFocus from "~/lib/terminal-focus";

let focus: typeof TerminalFocus;

beforeEach(async () => {
  vi.resetModules();
  focus = await import("~/lib/terminal-focus");
});

it("knows the user left the terminal they asked for, until they come back to it", () => {
  focus.askTerminalOf("s1");
  expect(focus.userLeftTerminalOf("s1")).toBe(false);

  focus.noteUserAt("elsewhere");
  expect(focus.userLeftTerminalOf("s1")).toBe(true);
  expect(focus.userLeftTerminalOf("s2")).toBe(false);

  focus.noteUserAt("terminal");
  expect(focus.userLeftTerminalOf("s1")).toBe(false);
});

it("keeps where the user went between their gesture and the page of the session", () => {
  focus.askTerminalOf("s1");
  focus.noteUserAt("elsewhere");

  focus.awaitTerminalOf("s1");

  expect(focus.userLeftTerminalOf("s1")).toBe(true);
});

it("forgets where the user went once they leave the page, or go to another session", () => {
  const leave = focus.awaitTerminalOf("s1");
  focus.noteUserAt("elsewhere");
  leave();
  focus.awaitTerminalOf("s1");
  expect(focus.userLeftTerminalOf("s1")).toBe(false);

  focus.noteUserAt("elsewhere");
  focus.awaitTerminalOf("s2");
  expect(focus.userLeftTerminalOf("s2")).toBe(false);
});

it("leaving a page keeps what was asked of the next one", () => {
  const leave = focus.awaitTerminalOf("s1");
  focus.askTerminalOf("s2");
  focus.noteUserAt("elsewhere");

  leave();

  expect(focus.userLeftTerminalOf("s2")).toBe(true);
});

it("asks again only for the terminal already asked for", () => {
  focus.askTerminalOf("s1");
  focus.noteUserAt("elsewhere");

  focus.askTerminalAgain("s2");
  expect(focus.userLeftTerminalOf("s1")).toBe(true);
  focus.askTerminalAgain("s1");
  expect(focus.userLeftTerminalOf("s1")).toBe(false);
});
