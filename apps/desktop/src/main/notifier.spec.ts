import { EventEmitter } from "node:events";

import { NOTIFICATION_MESSAGE } from "@repo/sdk/electron-bridge";
import type {
  Notification,
  NotificationPermission,
  NotificationTarget,
} from "@repo/sdk/electron-bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  NOTIFICATION_BURST_MS,
  NOTIFICATION_SETTINGS_PANE,
  Notifier,
  type ShownNotificationOptions,
  TEST_NOTIFICATION,
} from "./notifier.js";

const TASK_ID = "0190a6e0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a6e0-0000-7000-8000-000000000002";
const OTHER_SESSION_ID = "0190a6e0-0000-7000-8000-000000000003";

function sessionTarget(sessionId: string): NotificationTarget {
  return { kind: "session", taskId: TASK_ID, sessionId };
}

function commentTarget(threadId: string): NotificationTarget {
  return {
    kind: "thread",
    orgId: "0190a6e0-0000-7000-8000-000000000009",
    taskId: TASK_ID,
    memberTask: false,
    path: "docs/plan.md",
    threadId,
  };
}

class FakeShown extends EventEmitter {
  public readonly show = vi.fn();
  public readonly close = vi.fn();

  public constructor(public readonly options: ShownNotificationOptions) {
    super();
  }
}

function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: "n1",
    kind: "reply-finished",
    title: "Fix login",
    subtitle: "Finished · in Sign-in flow",
    body: "I changed the redirect after sign-in.",
    target: { kind: "session", taskId: TASK_ID, sessionId: SESSION_ID },
    sound: true,
    ...overrides,
  };
}

function closed(shown: readonly FakeShown[]): number[] {
  return shown.map((one) => one.close.mock.calls.length);
}

type WindowState = {
  focused: boolean;
  visible: boolean;
  minimized: boolean;
  loading?: boolean;
};

function setup(
  options: {
    window?: WindowState | null;
    bundleId?: string | null;
    platform?: NodeJS.Platform;
    supported?: boolean;
  } = {},
) {
  const state: WindowState | null =
    options.window === undefined
      ? { focused: false, visible: true, minimized: false }
      : options.window;
  const send = vi.fn<(channel: string, notification: Notification) => void>();
  const shown: FakeShown[] = [];
  const opened: (NotificationTarget | null)[] = [];
  const permissions: NotificationPermission[] = [];
  const externals: string[] = [];
  let now = 1_000;
  const notifier = new Notifier({
    window: () =>
      state === null
        ? null
        : {
            isFocused: () => state.focused,
            isVisible: () => state.visible,
            isMinimized: () => state.minimized,
            webContents: { send, isLoading: () => state.loading === true },
          },
    create: (shownOptions) => {
      const fake = new FakeShown(shownOptions);
      shown.push(fake);
      return fake;
    },
    open: (target) => {
      opened.push(target);
    },
    permissionChanged: (permission) => {
      permissions.push(permission);
    },
    openSystemSettings: async (url) => {
      externals.push(url);
    },
    bundleId:
      options.bundleId === undefined ? "sh.verdikt.desktop" : options.bundleId,
    platform: options.platform ?? "darwin",
    supported: options.supported ?? true,
    now: () => now,
    logger: { warn: vi.fn() },
  });
  return {
    notifier,
    state,
    send,
    shown,
    opened,
    permissions,
    externals,
    later: (ms: number) => {
      now += ms;
    },
  };
}

describe("Notifier", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands the notification to the page when the window is focused", () => {
    const { notifier, send, shown } = setup({
      window: { focused: true, visible: true, minimized: false },
    });

    notifier.notify(notification());

    expect(send.mock.calls).toEqual([[NOTIFICATION_MESSAGE, notification()]]);
    expect(shown).toEqual([]);
  });

  it.each([
    ["is not focused", { focused: false, visible: true, minimized: false }],
    ["is hidden", { focused: true, visible: false, minimized: false }],
    ["is minimized", { focused: true, visible: true, minimized: true }],
  ])(
    "shows a system notification with the title, subtitle and body when the window %s",
    (_name, window) => {
      const { notifier, send, shown } = setup({ window });

      notifier.notify(notification());

      expect(send).not.toHaveBeenCalled();
      expect(shown.map((one) => one.options)).toEqual([
        {
          title: "Fix login",
          subtitle: "Finished · in Sign-in flow",
          body: "I changed the redirect after sign-in.",
          silent: false,
        },
      ]);
      expect(shown[0]?.show).toHaveBeenCalledOnce();
    },
  );

  it("shows a system notification when no window is open", () => {
    const { notifier, shown } = setup({ window: null });

    notifier.notify(notification());

    expect(shown).toHaveLength(1);
  });

  it("shows a system notification while the page of a focused window still loads", () => {
    const { notifier, send, shown } = setup({
      window: { focused: true, visible: true, minimized: false, loading: true },
    });

    notifier.notify(notification());

    expect(send).not.toHaveBeenCalled();
    expect(shown).toHaveLength(1);
  });

  it("never names a sound, so macOS plays its own (Orca #26043)", () => {
    const { notifier, shown } = setup();

    notifier.notify(notification());

    expect(shown[0]?.options).not.toHaveProperty("sound");
    expect(shown[0]?.options.silent).toBe(false);
  });

  it("is silent when the sound is off", () => {
    const { notifier, shown } = setup();

    notifier.notify(notification({ sound: false }));

    expect(shown[0]?.options.silent).toBe(true);
  });

  it("plays one sound for notifications that come together (T3 #17439)", () => {
    const { notifier, shown, later } = setup();

    notifier.notify(notification({ id: "n1" }));
    later(100);
    notifier.notify(notification({ id: "n2" }));
    later(100);
    notifier.notify(notification({ id: "n3" }));
    later(NOTIFICATION_BURST_MS);
    notifier.notify(notification({ id: "n4" }));

    expect(shown.map((one) => one.options.silent)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("sounds again during a steady run of notifications, once per burst window", () => {
    const { notifier, shown, later } = setup();

    for (const id of ["n1", "n2", "n3", "n4", "n5"]) {
      notifier.notify(notification({ id }));
      later(NOTIFICATION_BURST_MS / 2);
    }

    expect(shown.map((one) => one.options.silent)).toEqual([
      false,
      true,
      false,
      true,
      false,
    ]);
  });

  it("counts a burst across the page and the system, so a focus change in between plays no second sound", () => {
    const { notifier, state, send, shown, later } = setup({
      window: { focused: true, visible: true, minimized: false },
    });

    notifier.notify(notification({ id: "n1" }));
    later(100);
    notifier.notify(notification({ id: "n2" }));
    if (state !== null) state.focused = false;
    later(100);
    notifier.notify(notification({ id: "n3" }));

    expect(send.mock.calls.map(([, sent]) => sent.sound)).toEqual([
      true,
      false,
    ]);
    expect(shown[0]?.options.silent).toBe(true);
  });

  it("starts no burst with a notification that asks for no sound", () => {
    const { notifier, shown, later } = setup();

    notifier.notify(notification({ id: "n1", sound: false }));
    later(100);
    notifier.notify(notification({ id: "n2" }));

    expect(shown.map((one) => one.options.silent)).toEqual([true, false]);
  });

  it("shows one notification per event, never twice the same one (Orca #47759)", () => {
    const { notifier, shown } = setup();

    notifier.notify(notification({ id: "n1" }));
    notifier.notify(notification({ id: "n1" }));
    notifier.notify(notification({ id: "n2" }));

    expect(shown).toHaveLength(2);
  });

  it("opens the exact target a notification was about when it is clicked (Orca #15943)", () => {
    const { notifier, shown, opened } = setup();
    const other: NotificationTarget = {
      kind: "session",
      taskId: TASK_ID,
      sessionId: OTHER_SESSION_ID,
    };

    notifier.notify(notification({ id: "n1" }));
    notifier.notify(notification({ id: "n2", target: other }));
    shown[1]?.emit("click");

    expect(opened).toEqual([other]);
  });

  it("keeps each notification until it is clicked or closed, so its click still lands", () => {
    const { notifier, shown } = setup();

    notifier.notify(notification({ id: "n1" }));
    notifier.notify(
      notification({ id: "n2", target: sessionTarget(OTHER_SESSION_ID) }),
    );
    expect(notifier.held()).toBe(2);

    shown[0]?.emit("click");
    shown[1]?.emit("close");

    expect(notifier.held()).toBe(0);
  });

  it("lets go of the oldest notifications the system never reports on", () => {
    const { notifier } = setup();

    for (let index = 0; index < 80; index += 1) {
      notifier.notify(
        notification({ id: `n${index}`, target: commentTarget(`t${index}`) }),
      );
    }

    expect(notifier.held()).toBe(50);
  });

  describe("one system notification per session", () => {
    it("replaces the one a session already shows with its newer one", () => {
      const { notifier, shown } = setup();

      notifier.notify(notification({ id: "n1" }));
      notifier.notify(notification({ id: "n2", kind: "needs-you" }));

      expect(shown[0]?.close).toHaveBeenCalledOnce();
      expect(shown[1]?.show).toHaveBeenCalledOnce();
      expect(shown[1]?.close).not.toHaveBeenCalled();
      expect(notifier.held()).toBe(1);
    });

    it("still replaces a session's one after more recent ones pushed it out of those held", () => {
      const { notifier, shown } = setup();

      notifier.notify(notification({ id: "n1" }));
      for (let index = 0; index < 60; index += 1) {
        notifier.notify(
          notification({ id: `c${index}`, target: commentTarget(`t${index}`) }),
        );
      }
      notifier.notify(notification({ id: "n2" }));

      expect(shown[0]?.close).toHaveBeenCalledOnce();
    });

    it("lets a newer request of the user replace the one before it", () => {
      const { notifier, shown } = setup();

      notifier.notify(notification({ id: "n1", kind: "needs-you" }));
      notifier.notify(notification({ id: "n2", kind: "needs-you" }));

      expect(shown[0]?.close).toHaveBeenCalledOnce();
      expect(shown).toHaveLength(2);
    });

    it("keeps the one that needs the user: a finished reply of its session shows nothing and plays nothing", () => {
      const { notifier, shown, later } = setup();

      notifier.notify(notification({ id: "n1", kind: "needs-you" }));
      later(NOTIFICATION_BURST_MS);
      notifier.notify(notification({ id: "n2" }));
      later(100);
      notifier.notify(
        notification({ id: "n3", target: sessionTarget(OTHER_SESSION_ID) }),
      );

      expect(shown.map((one) => one.options.silent)).toEqual([false, false]);
      expect(shown[0]?.close).not.toHaveBeenCalled();
    });

    it("shows a finished reply again once the one that needed the user is gone", () => {
      const { notifier, shown } = setup();

      notifier.notify(notification({ id: "n1", kind: "needs-you" }));
      shown[0]?.emit("close");
      notifier.notify(notification({ id: "n2" }));

      expect(shown).toHaveLength(2);
    });

    it("keeps the notifications of other sessions and of comments", () => {
      const { notifier, shown } = setup();

      notifier.notify(notification({ id: "n1" }));
      notifier.notify(
        notification({ id: "n2", target: sessionTarget(OTHER_SESSION_ID) }),
      );
      notifier.notify(
        notification({ id: "n3", kind: "comment", target: commentTarget("t") }),
      );
      notifier.notify(
        notification({ id: "n4", kind: "comment", target: commentTarget("t") }),
      );

      expect(shown.map((one) => one.close.mock.calls.length)).toEqual([
        0, 0, 0, 0,
      ]);
      expect(notifier.held()).toBe(4);
    });

    it("leaves the system's notification of a session alone when the page shows a banner for it", () => {
      const { notifier, state, send, shown } = setup();

      notifier.notify(notification({ id: "n1", kind: "needs-you" }));
      if (state !== null) state.focused = true;
      notifier.notify(notification({ id: "n2", kind: "needs-you" }));

      expect(send).toHaveBeenCalledOnce();
      expect(shown[0]?.close).not.toHaveBeenCalled();
    });

    it("clears what a session shows once the user opens it, and only that session", () => {
      const { notifier, shown } = setup();

      notifier.notify(notification({ id: "n1", kind: "needs-you" }));
      notifier.notify(
        notification({ id: "n2", target: sessionTarget(OTHER_SESSION_ID) }),
      );
      notifier.clear({ kind: "session", sessionId: SESSION_ID });
      notifier.clear({ kind: "session", sessionId: SESSION_ID });
      notifier.notify(notification({ id: "n3" }));

      expect(shown[0]?.close).toHaveBeenCalledOnce();
      expect(shown[1]?.close).not.toHaveBeenCalled();
      expect(shown).toHaveLength(3);
      expect(notifier.held()).toBe(2);
    });
  });

  describe("what a flow no longer waits for", () => {
    const RUN_ID = "0190a6e0-0000-7000-8000-000000000004";
    const OTHER_TASK_ID = "0190a6e0-0000-7000-8000-000000000005";

    function ofStep(
      id: string,
      { runId = RUN_ID, taskId = TASK_ID } = {},
    ): Notification {
      return notification({
        id,
        kind: "needs-you",
        target: { kind: "step", taskId, runId, seq: 2 },
      });
    }

    it("clears the one notification named, and no other of its step", () => {
      const { notifier, shown } = setup();
      notifier.notify(ofStep("needs-you:2"));
      notifier.notify(ofStep("run-ended"));

      notifier.clear({ kind: "notification", id: "needs-you:2" });

      expect(closed(shown)).toEqual([1, 0]);
      expect(notifier.held()).toBe(1);
    });

    function failure(seq: number, runId = RUN_ID): Notification {
      return {
        ...ofStep(`step-failed:${runId}:${seq}`, { runId }),
        kind: "step-failed",
      };
    }

    it("clears the failed steps of a run, and neither its other notifications nor another run's failures", () => {
      const { notifier, shown } = setup();
      notifier.notify(failure(2));
      notifier.notify(ofStep("budget"));
      notifier.notify(failure(2, OTHER_SESSION_ID));

      notifier.clear({ kind: "failed-steps", runId: RUN_ID });

      expect(closed(shown)).toEqual([1, 0, 0]);
    });

    it("clears a step that failed at the limit of its loop, told as one that needs the user", () => {
      const { notifier, shown } = setup();
      notifier.notify({ ...failure(2), kind: "needs-you" });

      notifier.clear({ kind: "failed-steps", runId: RUN_ID });

      expect(closed(shown)).toEqual([1]);
    });

    it("shows a step that fails again after a retry, even when its first failure was already clicked away", () => {
      const { notifier, shown } = setup();
      notifier.notify(failure(2));
      shown[0]?.emit("click");

      notifier.clear({ kind: "failed-steps", runId: RUN_ID });
      notifier.notify(failure(2));

      expect(shown).toHaveLength(2);
    });

    it("clears a held step and an interrupted run with the failed steps of their run", () => {
      const { notifier, shown } = setup();
      notifier.notify(ofStep(`step-held:${RUN_ID}:1`));
      notifier.notify(ofStep(`run-interrupted:${RUN_ID}`));

      notifier.clear({ kind: "failed-steps", runId: RUN_ID });

      expect(closed(shown)).toEqual([1, 1]);
    });

    it("keeps an interrupted run once its task is off, which is what it says, and clears a task that did not start", () => {
      const { notifier, shown } = setup();
      notifier.notify(ofStep(`run-interrupted:${RUN_ID}`));
      notifier.notify(
        notification({
          id: "not-started",
          kind: "step-failed",
          target: { kind: "task", taskId: TASK_ID },
        }),
      );

      notifier.clear({ kind: "task", taskId: TASK_ID });

      expect(closed(shown)).toEqual([0, 1]);
    });

    it("never shows a comment twice, though its task was cleared", () => {
      const { notifier, shown } = setup();
      const comment = notification({
        id: "comment",
        kind: "comment",
        target: commentTarget("t"),
      });
      notifier.notify(comment);

      notifier.clear({ kind: "task", taskId: TASK_ID });
      notifier.notify(comment);

      expect(shown).toHaveLength(1);
    });

    it("lets go of the oldest it could clear, once it holds too many of them", () => {
      const { notifier, shown } = setup();
      for (let seq = 0; seq < 60; seq += 1) {
        notifier.notify(failure(seq));
      }

      notifier.clear({ kind: "run", runId: RUN_ID });

      expect(closed(shown).filter((times) => times === 1)).toHaveLength(50);
    });

    it("clears every notification of a run, and none of another run", () => {
      const { notifier, shown } = setup();
      notifier.notify(ofStep("question"));
      notifier.notify(ofStep("budget"));
      notifier.notify(ofStep("other", { runId: OTHER_SESSION_ID }));

      notifier.clear({ kind: "run", runId: RUN_ID });

      expect(closed(shown)).toEqual([1, 1, 0]);
    });

    it("clears what the steps and sessions of a task show, and keeps its comments and the other tasks", () => {
      const { notifier, shown } = setup();
      notifier.notify(ofStep("question"));
      notifier.notify(notification({ id: "session" }));
      notifier.notify(
        notification({
          id: "comment",
          kind: "comment",
          target: commentTarget("t"),
        }),
      );
      notifier.notify(ofStep("other", { taskId: OTHER_TASK_ID }));

      notifier.clear({ kind: "task", taskId: TASK_ID });

      expect(closed(shown)).toEqual([1, 1, 0, 0]);
    });
  });

  it("clears what an automation shows, its held runs included, and shows a held run again once it was cleared", () => {
    const { notifier, shown } = setup();
    const automationId = TASK_ID;
    const held = notification({
      id: "held",
      kind: "needs-you",
      target: { kind: "held-run", automationId, occurrenceId: SESSION_ID },
    });
    notifier.notify(
      notification({
        id: "paused",
        target: { kind: "automation", automationId },
      }),
    );
    notifier.notify(held);
    notifier.notify(
      notification({
        id: "other",
        target: { kind: "automation", automationId: OTHER_SESSION_ID },
      }),
    );

    notifier.clear({ kind: "notification", id: "held" });
    notifier.notify(held);
    expect(closed(shown)).toEqual([0, 1, 0, 0]);

    notifier.clear({ kind: "automation", automationId });
    expect(closed(shown)).toEqual([1, 1, 0, 1]);
  });

  it("learns that macOS allows notifications once one shows", () => {
    const { notifier, shown, permissions } = setup();

    expect(notifier.permission()).toBe("unknown");
    notifier.notify(notification());
    shown[0]?.emit("show");
    shown[0]?.emit("show");

    expect(notifier.permission()).toBe("allowed");
    expect(permissions).toEqual(["allowed"]);
  });

  it("learns that macOS blocks notifications when one fails (electron#45570)", () => {
    const { notifier, shown, permissions } = setup();

    notifier.notify(notification());
    shown[0]?.emit("failed", {}, "Notifications are not allowed");

    expect(notifier.permission()).toBe("blocked");
    expect(permissions).toEqual(["blocked"]);
    expect(notifier.held()).toBe(0);
  });

  it("sends a test notification to macOS even when the window is focused, and answers what macOS did", async () => {
    const { notifier, shown, send } = setup({
      window: { focused: true, visible: true, minimized: false },
    });

    const answer = notifier.test();
    shown[0]?.emit("show");

    await expect(answer).resolves.toBe("allowed");
    expect(send).not.toHaveBeenCalled();
    expect(shown[0]?.options).toEqual({
      title: TEST_NOTIFICATION.title,
      subtitle: "",
      body: TEST_NOTIFICATION.body,
      silent: false,
    });
  });

  it("answers that macOS blocks notifications when the test fails", async () => {
    const { notifier, shown } = setup();

    const answer = notifier.test();
    shown[0]?.emit("failed", {}, "Notifications are not allowed");

    await expect(answer).resolves.toBe("blocked");
  });

  it("answers what it knew when macOS says nothing about the test", async () => {
    const { notifier } = setup();

    const answer = notifier.test();
    await vi.runAllTimersAsync();

    await expect(answer).resolves.toBe("unknown");
  });

  it("brings Verdikt to the front without a target when the test notification is clicked", () => {
    const { notifier, shown, opened } = setup();

    void notifier.test();
    shown[0]?.emit("click");

    expect(opened).toEqual([null]);
  });

  it("opens Verdikt's own page of the macOS notification settings", async () => {
    const { notifier, externals } = setup({ bundleId: "sh.verdikt.desktop" });

    await notifier.openSystemSettings();

    expect(externals).toEqual([
      "x-apple.systempreferences:com.apple.preference.notifications?id=sh.verdikt.desktop",
    ]);
  });

  it("opens the notification settings pane when the app has no bundle id", async () => {
    const { notifier, externals } = setup({ bundleId: null });

    await notifier.openSystemSettings();

    expect(externals).toEqual([NOTIFICATION_SETTINGS_PANE]);
  });

  describe("on Linux", () => {
    it("puts the subtitle above the body, since Linux shows no subtitle", () => {
      const { notifier, shown } = setup({ platform: "linux" });

      notifier.notify(notification());

      expect(shown[0]?.options).toEqual({
        title: "Fix login",
        subtitle: "",
        body: "Finished · in Sign-in flow\nI changed the redirect after sign-in.",
        silent: false,
      });
    });

    it("shows the body alone when there is no subtitle", async () => {
      const { notifier, shown } = setup({ platform: "linux" });

      void notifier.test();

      expect(shown[0]?.options.body).toBe(TEST_NOTIFICATION.body);
    });

    it("opens nothing for the notification settings, which Linux has no one place for", async () => {
      const { notifier, externals } = setup({ platform: "linux" });

      await notifier.openSystemSettings();

      expect(externals).toEqual([]);
    });
  });

  it("says notifications are blocked from the start when the system cannot show any", () => {
    const { notifier } = setup({ platform: "linux", supported: false });

    expect(notifier.permission()).toBe("blocked");
  });
});
