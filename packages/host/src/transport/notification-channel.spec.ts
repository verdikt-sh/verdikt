import {
  HOST_NOTIFY,
  HOST_CLEAR_NOTIFICATIONS,
  HOST_OPEN_NOTIFICATION_SETTINGS,
  HOST_TEST_NOTIFICATION,
  type HostToParentMessage,
} from "@repo/host/host-protocol";
import { NotificationChannel } from "@repo/host/transport/notification-channel";
import type { Notification } from "@repo/sdk/notification";
import { beforeEach, describe, expect, it } from "vitest";

const FINISHED: Notification = {
  id: "reply-finished:0190a3c2-7b1e-7c00-9000-000000000001:1",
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

describe("NotificationChannel", () => {
  let sent: HostToParentMessage[];
  let channel: NotificationChannel;

  beforeEach(() => {
    sent = [];
    let next = 0;
    channel = new NotificationChannel({
      send: (message) => {
        sent.push(message);
      },
      newRequestId: () => {
        next += 1;
        return `request-${String(next)}`;
      },
    });
  });

  it("sends a notification to the parent as it is", async () => {
    await channel.notify(FINISHED);

    expect(sent).toEqual([{ type: HOST_NOTIFY, notification: FINISHED }]);
  });

  it("refuses a notification the contract refuses, and sends nothing", async () => {
    await expect(channel.notify({ ...FINISHED, id: "" })).rejects.toThrow(
      TypeError,
    );

    expect(sent).toEqual([]);
  });

  it("asks the parent for a test notification and gives the permission it reports, which it then keeps", async () => {
    const tested = channel.test();

    expect(sent).toEqual([
      { type: HOST_TEST_NOTIFICATION, requestId: "request-1" },
    ]);
    channel.tested("request-1", "blocked");
    await expect(tested).resolves.toBe("blocked");
    expect(channel.permission()).toBe("blocked");
  });

  it("knows no permission until the parent reports one, then the last it reported", () => {
    expect(channel.permission()).toBe("unknown");

    channel.permissionChanged("allowed");
    channel.permissionChanged("blocked");

    expect(channel.permission()).toBe("blocked");
  });

  it("ignores a test answer no one waits for", () => {
    channel.tested("request-9", "allowed");

    expect(channel.permission()).toBe("allowed");
  });

  it("asks the parent to open the system settings", async () => {
    await channel.openSystemSettings();

    expect(sent).toEqual([{ type: HOST_OPEN_NOTIFICATION_SETTINGS }]);
  });

  it("asks the parent to clear the system notifications of a flow run, and sends nothing once it is lost", async () => {
    await channel.clear({ kind: "run", runId: "run-1" });
    channel.parentLost();
    await channel.clear({ kind: "run", runId: "run-2" });

    expect(sent).toEqual([
      {
        type: HOST_CLEAR_NOTIFICATIONS,
        scope: { kind: "run", runId: "run-1" },
      },
    ]);
  });

  it("answers a waiting test with the last known permission once the parent is lost, and sends nothing more", async () => {
    const tested = channel.test();

    channel.parentLost();
    await channel.notify(FINISHED);

    await expect(tested).resolves.toBe("unknown");
    await expect(channel.test()).resolves.toBe("unknown");
    expect(sent).toEqual([
      { type: HOST_TEST_NOTIFICATION, requestId: "request-1" },
    ]);
  });

  it("matches each test to its own answer, out of order, and takes the last permission told", async () => {
    const first = channel.test();
    const second = channel.test();

    channel.tested("request-2", "blocked");
    channel.tested("request-1", "allowed");
    channel.tested("request-1", "blocked");

    await expect(second).resolves.toBe("blocked");
    await expect(first).resolves.toBe("allowed");
    expect(channel.permission()).toBe("blocked");
  });

  it("answers later tests with the permission known when the parent was lost, and opens no settings", async () => {
    channel.permissionChanged("allowed");
    channel.parentLost();
    channel.parentLost();

    await expect(channel.test()).resolves.toBe("allowed");
    await channel.openSystemSettings();
    expect(sent).toEqual([]);
  });

  it("mints a request id of its own when it is given none", () => {
    const own = new NotificationChannel({
      send: (message) => {
        sent.push(message);
      },
    });

    void own.test();
    void own.test();

    const ids = sent.map((message) => Reflect.get(message, "requestId"));
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/u);
    expect(new Set(ids).size).toBe(2);
  });
});
