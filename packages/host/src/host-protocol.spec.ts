import {
  HOST_APP_ANSWERED,
  HOST_APP_REQUEST,
  HOST_CLEAR_NOTIFICATIONS,
  HOST_CONNECT,
  HOST_FATAL,
  HOST_FOLDER_PICKED,
  HOST_KEEP_AWAKE,
  HOST_LOOK_PRESENCE,
  HOST_MIGRATING,
  HOST_NOTIFICATION_PERMISSION,
  HOST_NOTIFICATION_TESTED,
  HOST_NOTIFY,
  HOST_OPEN_NOTIFICATION_SETTINGS,
  HOST_PAGE_GONE,
  HOST_PICK_FOLDER,
  HOST_PRESENCE_SEEN,
  HOST_PTY_CHANNEL,
  HOST_READY,
  HOST_CLEAR_PAGE_CACHE,
  HOST_PAGE_CACHE_CLEARED,
  HOST_SECRET_ANSWER,
  HOST_SECRET_REQUEST,
  HOST_SHUTDOWN,
  HOST_TEST_NOTIFICATION,
  HOST_SHORTCUT_CHANGES,
  HOST_THEME,
  HOST_WAKE,
  isHostToParentMessage,
  isParentToHostMessage,
  messageType,
  readRunId,
} from "@repo/host/host-protocol";
import { describe, expect, it } from "vitest";

const THEME = { mode: "system", lightTheme: "paper", darkTheme: "nord" };

const NOTIFICATION = {
  id: "reply-finished:1",
  kind: "reply-finished",
  title: "Add the limiter finished",
  subtitle: "Rate limit the public API",
  body: "The limiter is in place.",
  target: {
    kind: "session",
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  },
  sound: true,
};

const FROM_THE_PARENT: { good: object; bad: object[] }[] = [
  { good: { type: HOST_CONNECT }, bad: [] },
  { good: { type: HOST_PTY_CHANNEL }, bad: [] },
  { good: { type: HOST_PAGE_GONE }, bad: [] },
  { good: { type: HOST_WAKE }, bad: [] },
  { good: { type: HOST_SHUTDOWN }, bad: [] },
  {
    good: { type: HOST_SECRET_ANSWER, id: "r1", text: "sealed" },
    bad: [{ id: 1 }, { id: undefined }, { text: 1 }, { text: undefined }],
  },
  {
    good: { type: HOST_PAGE_CACHE_CLEARED, requestId: "r1", isCleared: true },
    bad: [{ requestId: "" }, { isCleared: undefined }],
  },
  {
    good: { type: HOST_SECRET_ANSWER, id: "r1", text: null },
    bad: [{ id: null }],
  },
  {
    good: {
      type: HOST_NOTIFICATION_TESTED,
      requestId: "r1",
      permission: "allowed",
    },
    bad: [{ requestId: "" }, { requestId: 1 }, { permission: "maybe" }],
  },
  {
    good: { type: HOST_NOTIFICATION_PERMISSION, permission: "blocked" },
    bad: [{ permission: "maybe" }, { permission: undefined }],
  },
  {
    good: { type: HOST_APP_ANSWERED, requestId: "r1", answer: "done" },
    bad: [{ requestId: "" }, { answer: "maybe" }, { answer: undefined }],
  },
  {
    good: {
      type: HOST_PRESENCE_SEEN,
      requestId: "r1",
      presence: { isLocked: false, idleMs: 4000 },
    },
    bad: [
      { requestId: "" },
      { presence: undefined },
      { presence: "away" },
      { presence: { isLocked: "no", idleMs: 0 } },
      { presence: { isLocked: false, idleMs: -1 } },
      { presence: { isLocked: false, idleMs: Number.NaN } },
      { presence: { isLocked: false } },
    ],
  },
  {
    good: { type: HOST_PRESENCE_SEEN, requestId: "r1", presence: null },
    bad: [{ requestId: null }],
  },
  {
    good: { type: HOST_FOLDER_PICKED, requestId: "r1", path: null },
    bad: [{ requestId: 1 }],
  },
];

const FROM_THE_HOST: { good: object; bad: object[] }[] = [
  { good: { type: HOST_READY, bootMs: 1, pid: 1 }, bad: [] },
  {
    good: { type: HOST_FATAL, reason: "crashed", message: "boom" },
    bad: [],
  },
  { good: { type: HOST_MIGRATING }, bad: [] },
  { good: { type: HOST_OPEN_NOTIFICATION_SETTINGS }, bad: [] },
  {
    good: { type: HOST_THEME, theme: THEME },
    bad: [
      { theme: undefined },
      { theme: "dark" },
      { theme: { ...THEME, mode: "sepia" } },
      { theme: { ...THEME, lightTheme: "nord" } },
      { theme: { ...THEME, darkTheme: "paper" } },
    ],
  },
  {
    good: { type: HOST_SHORTCUT_CHANGES, changes: { darwin: { find: [] } } },
    bad: [{ changes: undefined }, { changes: { darwin: { find: "k" } } }],
  },
  {
    good: { type: HOST_SECRET_REQUEST, id: "r1", action: "encrypt", text: "a" },
    bad: [{ id: 1 }, { action: "burn" }, { text: null }],
  },
  {
    good: { type: HOST_CLEAR_PAGE_CACHE, requestId: "r1", cache: "shaders" },
    bad: [{ requestId: "" }, { cache: "cookies" }],
  },
  {
    good: { type: HOST_SECRET_REQUEST, id: "r1", action: "decrypt", text: "" },
    bad: [],
  },
  {
    good: { type: HOST_NOTIFY, notification: NOTIFICATION },
    bad: [
      { notification: null },
      { notification: { ...NOTIFICATION, id: "" } },
    ],
  },
  {
    good: {
      type: HOST_APP_REQUEST,
      requestId: "r1",
      request: { kind: "quit" },
    },
    bad: [{ requestId: "" }, { request: null }, { request: { kind: "erase" } }],
  },
  {
    good: {
      type: HOST_APP_REQUEST,
      requestId: "r1",
      request: { kind: "install-update", version: "1.2.3" },
    },
    bad: [{ request: { kind: "install-update", version: "../1" } }],
  },
  {
    good: {
      type: HOST_APP_REQUEST,
      requestId: "r1",
      request: { kind: "show", link: null },
    },
    bad: [{ request: { kind: "show", link: { kind: "elsewhere" } } }],
  },
  {
    good: { type: HOST_LOOK_PRESENCE, requestId: "r1" },
    bad: [{ requestId: "" }, { requestId: null }],
  },
  {
    good: { type: HOST_KEEP_AWAKE, isAwake: true },
    bad: [{ isAwake: undefined }, { isAwake: "yes" }],
  },
  {
    good: { type: HOST_KEEP_AWAKE, isAwake: false },
    bad: [{ isAwake: null }],
  },
  {
    good: { type: HOST_TEST_NOTIFICATION, requestId: "r1" },
    bad: [{ requestId: "" }, { requestId: null }],
  },
];

describe.each([
  {
    name: "the parent sends",
    cases: FROM_THE_PARENT,
    accepts: isParentToHostMessage,
    refuses: isHostToParentMessage,
  },
  {
    name: "the host sends",
    cases: FROM_THE_HOST,
    accepts: isHostToParentMessage,
    refuses: isParentToHostMessage,
  },
])("each message $name", ({ cases, accepts, refuses }) => {
  it.each(cases)("is taken on its own side only: $good", ({ good }) => {
    expect(accepts(good)).toBe(true);
    expect(refuses(good)).toBe(false);
  });

  it.each(
    cases.flatMap(({ good, bad }) => bad.map((change) => ({ good, change }))),
  )("is refused once $change is wrong in $good", ({ good, change }) => {
    expect(accepts({ ...good, ...change })).toBe(false);
  });

  it.each([null, undefined, "noise", 3, {}, [], { type: "verdikt:host:new" }])(
    "is refused when it is %j",
    (value) => {
      expect(accepts(value)).toBe(false);
    },
  );
});

describe("messageType", () => {
  it.each([null, undefined, "text", 3])("is null for %j", (value) => {
    expect(messageType(value)).toBeNull();
  });
});

describe("readRunId", () => {
  it.each([
    [{ VERDIKT_RUN_ID: "run-1" }, "run-1"],
    [{ VERDIKT_RUN_ID: "" }, null],
    [{}, null],
  ])("reads %j as %j", (env, run) => {
    expect(readRunId(env as unknown as NodeJS.ProcessEnv)).toBe(run);
  });
});

describe("the host protocol", () => {
  it("takes a picked folder or a cancelled pick from the parent, with its request", () => {
    expect(
      isParentToHostMessage({
        type: HOST_FOLDER_PICKED,
        requestId: "r1",
        path: "/code/platform",
      }),
    ).toBe(true);
    expect(
      isParentToHostMessage({
        type: HOST_FOLDER_PICKED,
        requestId: "r1",
        path: null,
      }),
    ).toBe(true);
  });

  it.each([
    ["no request", { type: HOST_FOLDER_PICKED, path: "/code" }],
    [
      "an empty request",
      { type: HOST_FOLDER_PICKED, requestId: "", path: null },
    ],
    ["no path", { type: HOST_FOLDER_PICKED, requestId: "r1" }],
    ["an empty path", { type: HOST_FOLDER_PICKED, requestId: "r1", path: "" }],
    [
      "a path that is not text",
      { type: HOST_FOLDER_PICKED, requestId: "r1", path: 3 },
    ],
  ])("refuses a picked folder with %s", (_name, message) => {
    expect(isParentToHostMessage(message)).toBe(false);
  });

  it("takes a wake from the parent", () => {
    expect(isParentToHostMessage({ type: HOST_WAKE })).toBe(true);
  });

  it("still takes the messages it took before", () => {
    expect(isParentToHostMessage({ type: HOST_CONNECT })).toBe(true);
    expect(isParentToHostMessage({ type: HOST_PICK_FOLDER })).toBe(false);
  });

  it("sends the parent a pick with its request, and nothing without one", () => {
    expect(
      isHostToParentMessage({ type: HOST_PICK_FOLDER, requestId: "r1" }),
    ).toBe(true);
    expect(isHostToParentMessage({ type: HOST_PICK_FOLDER })).toBe(false);
    expect(
      isHostToParentMessage({ type: HOST_PICK_FOLDER, requestId: 1 }),
    ).toBe(false);
    expect(isHostToParentMessage({ type: HOST_THEME, theme: THEME })).toBe(
      true,
    );
    expect(isHostToParentMessage({ type: HOST_READY, bootMs: 1, pid: 1 })).toBe(
      true,
    );
  });

  it("asks the parent to clear the notifications of a session or a flow run, and of none it cannot name", () => {
    expect(
      isHostToParentMessage({
        type: HOST_CLEAR_NOTIFICATIONS,
        scope: { kind: "run", runId: "run-1" },
      }),
    ).toBe(true);
    for (const scope of [
      undefined,
      { kind: "run" },
      { kind: "session", sessionId: "" },
    ]) {
      expect(
        isHostToParentMessage({
          type: HOST_CLEAR_NOTIFICATIONS,
          scope,
        }),
      ).toBe(false);
    }
  });
});
