import { describe, expect, it } from "vitest";

import { isAppLink, isReleaseVersion } from "./electron-bridge.js";

const DOC = {
  kind: "doc",
  server: "https://verdikt.northwind.dev",
  taskId: "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d",
  path: ".verdikt/tasks/speed-up/plan.md",
} as const;

describe("isAppLink for a document link", () => {
  it("accepts a document link with its three fields", () => {
    expect(isAppLink(DOC)).toBe(true);
  });

  it.each([
    ["a field too many", { ...DOC, token: "k7Qm2x9RtVbA4nLp" }],
    [
      "a missing field",
      { kind: "doc", server: DOC.server, taskId: DOC.taskId },
    ],
    ["a path that is not text", { ...DOC, path: 7 }],
    ["a task id that is not text", { ...DOC, taskId: null }],
  ])("refuses one with %s", (_case, link) => {
    expect(isAppLink(link)).toBe(false);
  });
});

const ORG = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8e";

const THREAD = {
  kind: "thread",
  orgId: ORG,
  taskId: DOC.taskId,
  memberTask: true,
  path: DOC.path,
  threadId: "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8f",
} as const;

describe("isAppLink for the target of a notification", () => {
  it.each([
    [
      "a session",
      { kind: "session", taskId: DOC.taskId, sessionId: DOC.taskId },
    ],
    ["a thread", THREAD],
    ["the storage of an organisation", { kind: "storage", orgId: ORG }],
  ])("accepts %s", (_case, target) => {
    expect(isAppLink({ kind: "notification", target })).toBe(true);
  });

  it.each([
    ["a thread without its organisation", { ...THREAD, orgId: undefined }],
    ["the storage of no organisation", { kind: "storage" }],
    [
      "the storage with a field too many",
      { kind: "storage", orgId: ORG, tab: "storage" },
    ],
    ["a target it does not know", { kind: "later" }],
  ])("refuses %s", (_case, target) => {
    expect(isAppLink({ kind: "notification", target })).toBe(false);
  });
});

describe("isReleaseVersion", () => {
  it.each(["0.8.0", "0.8.0-beta.2", "12.0.31"])("accepts %s", (version) => {
    expect(isReleaseVersion(version)).toBe(true);
  });

  it.each([
    ["a tag", "v0.8.0"],
    ["a path", "0.8.0/../../evil"],
    ["another pre-release", "0.8.0-rc.1"],
    ["a number", 8],
  ])("refuses %s, which no release feed is under", (_label, version) => {
    expect(isReleaseVersion(version)).toBe(false);
  });
});
