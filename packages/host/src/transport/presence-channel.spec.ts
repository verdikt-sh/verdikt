import {
  HOST_LOOK_PRESENCE,
  type LookPresenceMessage,
} from "@repo/host/host-protocol";
import { PresenceChannel } from "@repo/host/transport/presence-channel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HERE = { isLocked: false, idleMs: 0 };
const AWAY = { isLocked: true, idleMs: 60_000 };

describe("PresenceChannel", () => {
  let sent: LookPresenceMessage[];
  let channel: PresenceChannel;

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    let next = 0;
    channel = new PresenceChannel({
      send: (message) => {
        sent.push(message);
      },
      timeoutMs: 1000,
      newRequestId: () => {
        next += 1;
        return `request-${String(next)}`;
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks the parent, and gives each look its own answer, out of order", async () => {
    const first = channel.look();
    const second = channel.look();

    expect(sent).toEqual([
      { type: HOST_LOOK_PRESENCE, requestId: "request-1" },
      { type: HOST_LOOK_PRESENCE, requestId: "request-2" },
    ]);
    channel.seen({ requestId: "request-2", presence: AWAY });
    channel.seen({ requestId: "request-1", presence: HERE });

    await expect(first).resolves.toEqual(HERE);
    await expect(second).resolves.toEqual(AWAY);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("answers null when the parent does not know", async () => {
    const look = channel.look();
    channel.seen({ requestId: "request-1", presence: null });

    await expect(look).resolves.toBeNull();
  });

  it("answers null once its time is up, and ignores the answer that comes later", async () => {
    const look = channel.look();

    await vi.advanceTimersByTimeAsync(1000);
    channel.seen({ requestId: "request-1", presence: HERE });

    await expect(look).resolves.toBeNull();
  });

  it("answers null to every look, waiting or later, once the parent is lost, and asks nothing more", async () => {
    const waiting = channel.look();

    channel.parentLost();

    await expect(waiting).resolves.toBeNull();
    await expect(channel.look()).resolves.toBeNull();
    expect(sent).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("mints a request id of its own when it is given none", () => {
    const own = new PresenceChannel({
      send: (message) => {
        sent.push(message);
      },
      timeoutMs: 1000,
    });

    void own.look();
    void own.look();

    expect(new Set(sent.map(({ requestId }) => requestId)).size).toBe(2);
  });
});
