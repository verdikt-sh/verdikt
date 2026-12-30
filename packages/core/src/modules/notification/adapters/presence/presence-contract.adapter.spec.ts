import { DelegatedPresenceAdapter } from "@repo/core/modules/notification/adapters/presence/delegated-presence.adapter";
import { FakePresenceAdapter } from "@repo/core/modules/notification/adapters/presence/fake-presence.adapter";
import type {
  Presence,
  PresencePort,
} from "@repo/core/modules/notification/adapters/presence/presence.port";
import { describe, expect, it } from "vitest";

interface Watched {
  port: PresencePort;
  set: (presence: Presence | null) => void;
}

function delegated(): Watched {
  let seen: Presence | null = { isLocked: false, idleMs: 0 };
  return {
    port: new DelegatedPresenceAdapter(() => Promise.resolve(seen)),
    set: (presence) => {
      seen = presence;
    },
  };
}

function fake(): Watched {
  const port = new FakePresenceAdapter();
  return { port, set: (presence) => port.set(presence) };
}

describe.each([
  ["DelegatedPresenceAdapter", delegated],
  ["FakePresenceAdapter", fake],
])("%s", (_name, make) => {
  it("tells whether the screen is locked and for how long nobody touched the computer", async () => {
    const { port, set } = make();
    set({ isLocked: true, idleMs: 90_000 });

    await expect(port.look()).resolves.toEqual({
      isLocked: true,
      idleMs: 90_000,
    });
  });

  it("answers null when nothing is known", async () => {
    const { port, set } = make();
    set(null);

    await expect(port.look()).resolves.toBeNull();
  });

  it("looks again each time it is asked", async () => {
    const { port, set } = make();

    await expect(port.look()).resolves.toEqual({ isLocked: false, idleMs: 0 });
    set({ isLocked: false, idleMs: 5000 });
    await expect(port.look()).resolves.toEqual({
      isLocked: false,
      idleMs: 5000,
    });
  });
});
