import type { Actor } from "@repo/host/command/actor";
import { AT_THE_TERMINAL } from "@repo/host/command/actor";
import {
  CommandLimits,
  COMMANDS_AT_ONCE,
  WAITS_AT_MOST,
} from "@repo/host/command/command-limits";
import { beforeEach, describe, expect, it } from "vitest";

const AGENT: Actor = { kind: "session", taskId: "t", sessionId: "a" };
const OTHER: Actor = { kind: "session", taskId: "t", sessionId: "b" };

function enterAll(
  limits: CommandLimits,
  { actor, count }: { actor: Actor; count: number },
) {
  return Promise.all(
    Array.from({ length: count }, () =>
      limits.enter(actor, new AbortController().signal),
    ),
  );
}

describe("CommandLimits", () => {
  let limits: CommandLimits;
  const staying = new AbortController().signal;

  beforeEach(() => {
    limits = new CommandLimits();
  });

  it("makes one command too many wait its turn, behind those of its own session alone", async () => {
    const [first] = await enterAll(limits, {
      actor: AGENT,
      count: COMMANDS_AT_ONCE,
    });
    let entered = false;
    const queued = limits.enter(AGENT, staying).then((seat) => {
      entered = true;
      return seat;
    });
    await limits.enter(OTHER, staying);
    expect(entered).toBe(false);

    first?.leave();
    first?.leave();
    await queued;
    expect(entered).toBe(true);
  });

  it("gives the place back while a command only waits", async () => {
    const seats = await enterAll(limits, {
      actor: AT_THE_TERMINAL,
      count: COMMANDS_AT_ONCE,
    });
    for (const seat of seats) {
      seat.waits();
    }
    await expect(limits.enter(AT_THE_TERMINAL, staying)).resolves.toBeDefined();
  });

  it("bounds how many wait at once, far higher for a person", async () => {
    const seats = await enterAll(limits, {
      actor: AGENT,
      count: WAITS_AT_MOST.session,
    });
    for (const seat of seats) {
      seat.waits();
    }
    const one = await limits.enter(AGENT, staying);
    expect(() => {
      one.waits();
    }).toThrow("already wait or follow something");
    expect(WAITS_AT_MOST.person).toBeGreaterThan(WAITS_AT_MOST.session);
  });

  it("forgets a command that leaves the queue", async () => {
    const [first, second] = await enterAll(limits, {
      actor: AGENT,
      count: COMMANDS_AT_ONCE,
    });
    const gone = new AbortController();
    const left = limits.enter(AGENT, gone.signal);
    gone.abort();
    await expect(left).rejects.toThrow("left the queue");
    first?.leave();
    second?.leave();
    await expect(limits.enter(AGENT, staying)).resolves.toBeDefined();
  });
});
