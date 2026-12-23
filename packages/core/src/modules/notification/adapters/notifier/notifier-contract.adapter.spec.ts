import {
  DelegatedNotifierAdapter,
  type NotifierDelegates,
} from "@repo/core/modules/notification/adapters/notifier/delegated-notifier.adapter";
import { FakeNotifierAdapter } from "@repo/core/modules/notification/adapters/notifier/fake-notifier.adapter";
import type {
  Notification,
  NotificationPermission,
  NotificationScope,
  NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import { describe, expect, it } from "vitest";

interface Notifier {
  port: NotifierPort;
  shown: () => readonly Notification[];
  settingsOpened: () => number;
  cleared: () => readonly NotificationScope[];
  willAnswerTest: (permission: NotificationPermission) => void;
}

function delegated(): Notifier {
  const shown: Notification[] = [];
  let known: NotificationPermission = "unknown";
  let answer: NotificationPermission = "allowed";
  let opened = 0;
  const cleared: NotificationScope[] = [];
  const delegates: NotifierDelegates = {
    notify: (notification) => {
      shown.push(notification);
      return Promise.resolve();
    },
    test: () => {
      known = answer;
      return Promise.resolve(known);
    },
    openSystemSettings: () => {
      opened += 1;
      return Promise.resolve();
    },
    clear: (scope) => {
      cleared.push(scope);
      return Promise.resolve();
    },
    permission: () => known,
  };
  return {
    port: new DelegatedNotifierAdapter(delegates),
    shown: () => shown,
    settingsOpened: () => opened,
    cleared: () => cleared,
    willAnswerTest: (permission) => {
      answer = permission;
    },
  };
}

function fake(): Notifier {
  const port = new FakeNotifierAdapter();
  return {
    port,
    shown: () => port.notified,
    settingsOpened: () => port.settingsOpened,
    cleared: () => port.cleared,
    willAnswerTest: (permission) => port.answerTestWith(permission),
  };
}

const FINISHED: Notification = {
  id: "reply-finished:0190a3c2-7b1e-7c00-9000-000000000001:1",
  kind: "reply-finished",
  title: "Rate limit finished",
  subtitle: "Rate limit the public API",
  body: "The limiter is in place.",
  target: {
    kind: "session",
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  },
  sound: true,
};

describe.each([
  ["DelegatedNotifierAdapter", delegated],
  ["FakeNotifierAdapter", fake],
])("%s", (_name, make) => {
  it("hands each notification on as it is", async () => {
    const { port, shown } = make();

    await port.notify(FINISHED);

    expect(shown()).toEqual([FINISHED]);
  });

  it("knows no permission before a test, then the one the test reports", async () => {
    const { port, willAnswerTest } = make();
    willAnswerTest("blocked");

    expect(port.permission()).toBe("unknown");
    await expect(port.test()).resolves.toBe("blocked");
    expect(port.permission()).toBe("blocked");
  });

  it("opens the system settings once per call", async () => {
    const { port, settingsOpened } = make();

    await port.openSystemSettings();
    await port.openSystemSettings();

    expect(settingsOpened()).toBe(2);
  });

  it("hands on each scope whose notifications to clear", async () => {
    const { port, cleared } = make();
    const scopes: NotificationScope[] = [
      { kind: "session", sessionId: "0190a3c2-7b1e-7c00-9000-000000000001" },
      { kind: "notification", id: "needs-you:run:2" },
    ];

    for (const scope of scopes) {
      await port.clear(scope);
    }

    expect(cleared()).toEqual(scopes);
  });
});
