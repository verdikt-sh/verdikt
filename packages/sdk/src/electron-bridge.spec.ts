import { describe, expect, it } from "vitest";

import {
  isAppLink,
  isInNotificationScope,
  isNotification,
  isReleaseVersion,
  isUpdateBlock,
  type Notification,
  type NotificationScope,
} from "./electron-bridge.js";
import { notificationSchema } from "./notification.contract.js";
import { updateBlockSchema } from "./release.contract.js";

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

describe("isAppLink for a place", () => {
  const PLACE = {
    kind: "place",
    taskId: "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d",
    path: null,
    orgId: null,
    memberTask: false,
  };

  it.each([PLACE, { ...PLACE, path: "plan.md", orgId: "o", memberTask: true }])(
    "takes %o",
    (link) => {
      expect(isAppLink(link)).toBe(true);
    },
  );

  it.each([
    ["no task", { ...PLACE, taskId: "" }],
    ["a path that is no text", { ...PLACE, path: 4 }],
    ["an empty organization", { ...PLACE, orgId: "" }],
    ["no word on whose task it is", { ...PLACE, memberTask: null }],
    ["an unknown field", { ...PLACE, extra: true }],
  ])("refuses %s", (_case, link) => {
    expect(isAppLink(link)).toBe(false);
  });
});

describe("isAppLink for the target of a notification", () => {
  it.each([
    [
      "a session",
      { kind: "session", taskId: DOC.taskId, sessionId: DOC.taskId },
    ],
    ["a thread", THREAD],
    ["the storage of an organisation", { kind: "storage", orgId: ORG }],
    ["a task", { kind: "task", taskId: DOC.taskId }],
    ["the agents", { kind: "agents" }],
    ["the unsent work of an organisation", { kind: "unsent", orgId: ORG }],
    ["an organisation", { kind: "organisation", orgId: ORG }],
    ["an automation", { kind: "automation", automationId: ORG }],
    [
      "a held run",
      { kind: "held-run", automationId: ORG, occurrenceId: DOC.taskId },
    ],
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
    ["a held run of no automation", { kind: "held-run", occurrenceId: ORG }],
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

const NOTIFICATION = {
  id: "comment:1",
  kind: "comment",
  title: "Alex commented",
  subtitle: "plan.md",
  body: "",
  target: {
    kind: "session",
    taskId: DOC.taskId,
    sessionId: ORG,
  },
  sound: false,
};

describe("isNotification", () => {
  it.each<[string, unknown]>([
    ["a whole notification", NOTIFICATION],
    ["the longest id", { ...NOTIFICATION, id: "a".repeat(200) }],
    ["an id too long", { ...NOTIFICATION, id: "a".repeat(201) }],
    ["an empty id", { ...NOTIFICATION, id: "" }],
    ["an unknown kind", { ...NOTIFICATION, kind: "launch-rockets" }],
    ["the longest title", { ...NOTIFICATION, title: "a".repeat(2000) }],
    ["a title too long", { ...NOTIFICATION, title: "a".repeat(2001) }],
    ["a subtitle that is no text", { ...NOTIFICATION, subtitle: null }],
    ["a body that is no text", { ...NOTIFICATION, body: 4 }],
    ["a target it does not know", { ...NOTIFICATION, target: { kind: "x" } }],
    ["a sound that is no boolean", { ...NOTIFICATION, sound: "on" }],
    ["an unknown field", { ...NOTIFICATION, extra: true }],
    ["a missing field", { id: "comment:1", kind: "comment" }],
    ["null", null],
    ["a text", "comment"],
  ])("judges %s as the contract does", (_case, notification) => {
    expect(isNotification(notification)).toBe(
      notificationSchema.safeParse(notification).success,
    );
  });
});

describe("isUpdateBlock", () => {
  it.each(["outside-applications", "notice-only", "elsewhere", null, 1])(
    "judges %s as the contract does",
    (block) => {
      expect(isUpdateBlock(block)).toBe(
        updateBlockSchema.safeParse(block).success,
      );
    },
  );
});

type Told = Pick<Notification, "id" | "target">;

const step = (id: string): Told => ({
  id,
  target: { kind: "step", taskId: "task", runId: "run", seq: 1 },
});
const session: Told = {
  id: "reply-finished:1",
  target: { kind: "session", taskId: "task", sessionId: "session" },
};
const held: Told = {
  id: "held-run:1",
  target: { kind: "held-run", automationId: "daily", occurrenceId: "one" },
};
const FAILED: NotificationScope = { kind: "failed-steps", runId: "run" };
const TASK: NotificationScope = { kind: "task", taskId: "task" };

describe("isInNotificationScope", () => {
  it.each<[string, Told, NotificationScope, boolean]>([
    ["its own id", session, { kind: "notification", id: session.id }, true],
    ["another id", session, { kind: "notification", id: "other" }, false],
    ["its session", session, { kind: "session", sessionId: "session" }, true],
    ["another session", session, { kind: "session", sessionId: "two" }, false],
    ["a failed step", step("step-failed:run:1"), FAILED, true],
    ["a held step", step("step-held:run:1"), FAILED, true],
    ["an interrupted run", step("run-interrupted:run"), FAILED, true],
    ["a step that asks", step("needs-you:run:1"), FAILED, false],
    [
      "any step of a run",
      step("needs-you:run:1"),
      { kind: "run", runId: "run" },
      true,
    ],
    ["a step of a task", step("needs-you:run:1"), TASK, true],
    ["a session of a task", session, TASK, true],
    ["a run its task interrupted", step("run-interrupted:run"), TASK, false],
    ["a held run", held, { kind: "automation", automationId: "daily" }, true],
    [
      "another automation",
      held,
      { kind: "automation", automationId: "weekly" },
      false,
    ],
  ])("covers %s or not", (_, told, scope, expected) => {
    expect(isInNotificationScope(told, scope)).toBe(expected);
  });
});
