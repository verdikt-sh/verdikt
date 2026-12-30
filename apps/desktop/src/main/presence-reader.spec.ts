import { describe, expect, it, vi } from "vitest";

import { PresenceReader } from "./presence-reader.js";

type IdleState = "active" | "idle" | "locked" | "unknown";

function readerOn({
  state,
  idleSeconds,
}: {
  state: () => IdleState;
  idleSeconds: number;
}) {
  const warn = vi.fn();
  const getSystemIdleState = vi.fn(state);
  return {
    warn,
    getSystemIdleState,
    reader: new PresenceReader({
      monitor: { getSystemIdleState, getSystemIdleTime: () => idleSeconds },
      logger: { warn },
    }),
  };
}

describe("PresenceReader", () => {
  it.each<[IdleState, boolean]>([
    ["active", false],
    ["idle", false],
    ["locked", true],
  ])(
    "reads a computer that is %s, with its idle time in ms",
    (state, isLocked) => {
      const { reader } = readerOn({ state: () => state, idleSeconds: 90 });

      expect(reader.look()).toEqual({ isLocked, idleMs: 90_000 });
    },
  );

  it("knows nothing when the system does not say", () => {
    const { reader } = readerOn({ state: () => "unknown", idleSeconds: 0 });

    expect(reader.look()).toBeNull();
  });

  it("knows nothing when the reading fails, and logs it", () => {
    const { reader, warn } = readerOn({
      state: () => {
        throw new Error("no display");
      },
      idleSeconds: 0,
    });

    expect(reader.look()).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("answers each look of the host, and reads once ahead so Linux starts its watchers", () => {
    const { reader, getSystemIdleState } = readerOn({
      state: () => "active",
      idleSeconds: 3,
    });
    const presenceSeen = vi.fn();
    let ready: (() => void) | null = null;
    let look: ((requestId: string) => void) | null = null;
    reader.listen({
      onReady: (listener) => {
        ready = () =>
          listener({ pid: 1, bootMs: 1, spawnToReadyMs: 1, generation: 1 });
      },
      onLookPresence: (listener) => {
        look = listener;
      },
      presenceSeen,
    });

    (ready as (() => void) | null)?.();
    expect(getSystemIdleState).toHaveBeenCalledOnce();
    expect(presenceSeen).not.toHaveBeenCalled();
    (look as ((requestId: string) => void) | null)?.("r1");

    expect(presenceSeen).toHaveBeenCalledExactlyOnceWith("r1", {
      isLocked: false,
      idleMs: 3000,
    });
  });
});
