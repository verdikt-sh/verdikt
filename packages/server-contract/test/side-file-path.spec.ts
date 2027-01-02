import { describe, expect, it } from "vitest";

import { isSideFilePath } from "../src/conversations.contract.js";

describe("isSideFilePath", () => {
  it.each([
    "subagents/agent-a1.jsonl",
    "tool-results/b.txt",
    "grok/session.sqlite",
    "a..b/.hidden",
  ])("takes %s", (path) => {
    expect(isSideFilePath(path)).toBe(true);
  });

  it.each([
    "",
    "/etc/passwd",
    "../conversation.jsonl",
    "subagents/../../a",
    "subagents//a",
    "subagents/.",
    "subagents/",
    String.raw`subagents\..\a`,
    "subagents/a\u0000b",
    "a".repeat(1025),
  ])("refuses %j", (path) => {
    expect(isSideFilePath(path)).toBe(false);
  });
});
