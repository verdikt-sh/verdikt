import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  PokeClosure,
  PokeListener,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerService } from "@repo/core/modules/server/server.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import type { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MINUTE_MS = 60_000;

const EVEN = 0.5;

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";

class ScriptedSockets {
  public readonly listeners: PokeListener[] = [];
  public closes = 0;
  public closeAtOnce: PokeClosure | null = null;

  public watch({ listener }: { listener: PokeListener }): { close(): void } {
    this.listeners.push(listener);
    if (this.closeAtOnce !== null) {
      listener.closed(this.closeAtOnce, null);
    }
    return {
      close: () => {
        this.closes += 1;
      },
    };
  }

  public get last(): PokeListener {
    const listener = this.listeners.at(-1);
    if (listener === undefined) {
      throw new Error("no socket was opened");
    }
    return listener;
  }
}

describe("SyncPokeService", () => {
  let sockets: ScriptedSockets;
  let checks: number;
  let wakes: number;
  let pokes: SyncPokeService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(EVEN);
    sockets = new ScriptedSockets();
    checks = 0;
    wakes = 0;
    const server = {
      check: () => {
        checks += 1;
        return Promise.resolve();
      },
    };
    pokes = new SyncPokeService(
      sockets as unknown as SyncSessionService,
      server as unknown as ServerService,
      new LoggingService(new FakeLoggerAdapter()),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    pokes.closeAll();
    vi.useRealTimers();
  });

  function open(): void {
    pokes.open(ORG, () => {
      wakes += 1;
    });
  }

  it("forgets the number it heard and asks for a pull once the server went back, on the same socket", () => {
    open();
    sockets.last.poke(90);
    pokes.pulled(ORG);

    pokes.rolledBack(ORG);

    expect([pokes.latestSeq(ORG), pokes.behind(ORG, 0)]).toEqual([0, true]);
    pokes.pulled(ORG);
    pokes.announced(ORG, 40);
    expect(pokes.behind(ORG, 40)).toBe(false);
    expect([sockets.listeners.length, sockets.closes]).toEqual([1, 0]);
  });

  it("opens one socket, keeps the highest sequence heard, and wakes the engine at each poke", () => {
    open();
    open();

    sockets.last.poke(7);
    sockets.last.poke(3);

    expect(sockets.listeners).toHaveLength(1);
    expect([pokes.latestSeq(ORG), wakes]).toEqual([7, 2]);
  });

  it.each([
    ["signed-out", 1],
    ["lost", 1],
    ["refused", 1],
    ["unreachable", 1],
  ] as const)(
    "on a socket closed as %s, checks the server %i time(s) and opens a new one at the next run",
    (why, checked) => {
      open();

      sockets.last.closed(why, null);
      open();

      expect([checks, wakes, sockets.listeners.length]).toEqual([
        checked,
        0,
        2,
      ]);
    },
  );

  it("forgets what it heard once closed, and hears nothing more from that socket", () => {
    open();
    sockets.last.poke(7);
    const closedOne = sockets.last;

    pokes.close(ORG);
    closedOne.poke(9);
    closedOne.closed("lost", null);

    expect([pokes.latestSeq(ORG), wakes, checks, sockets.closes]).toEqual([
      0, 1, 0, 1,
    ]);
  });

  it("asks for one pull after each socket it opens, even with no poke above the cursor", () => {
    open();
    const first = pokes.behind(ORG, 0);
    pokes.pulled(ORG);
    const after = pokes.behind(ORG, 0);
    sockets.last.closed("lost", null);
    open();

    expect([first, after, pokes.behind(ORG, 0)]).toEqual([true, false, true]);
  });

  it("asks for a pull when a poke goes past the cursor", () => {
    open();
    pokes.pulled(ORG);

    sockets.last.poke(4);

    expect([pokes.behind(ORG, 4), pokes.behind(ORG, 3)]).toEqual([false, true]);
  });

  it("is behind before its first pull, and again once closed", () => {
    const before = pokes.behind(ORG, 0);
    open();
    pokes.pulled(ORG);
    const pulled = pokes.behind(ORG, 0);
    pokes.close(ORG);

    expect([before, pulled, pokes.behind(ORG, 0)]).toEqual([true, false, true]);
  });

  it("stays behind until its cursor reaches the highest number a push or a pull announced", () => {
    open();
    pokes.pulled(ORG);

    pokes.announced(ORG, 9);
    pokes.announced(ORG, 5);

    expect([pokes.behind(ORG, 5), pokes.behind(ORG, 9)]).toEqual([true, false]);
  });

  it.each(["signed-out", "lost", "refused", "unreachable"] as const)(
    "keeps the pace of the series when the socket its check reopened closes as %s before it hears a change",
    (why) => {
      open();
      sockets.last.poke(5);
      sockets.last.closed(why, null);
      open();
      sockets.last.poke(5);
      sockets.last.closed(why, null);
      const quiet = checks;
      open();
      sockets.last.poke(5);
      sockets.last.poke(6);
      sockets.last.closed(why, null);

      expect([quiet, checks]).toEqual([1, 2]);
    },
  );

  it("checks again after a closure once the app woke it on purpose", () => {
    open();
    sockets.last.closed("lost", null);
    open();
    sockets.last.closed("lost", null);

    pokes.close(ORG);
    open();
    sockets.last.closed("lost", null);

    expect(checks).toBe(2);
  });

  it("opens again after a socket that closed while it was being opened", () => {
    sockets.closeAtOnce = "unreachable";
    open();
    sockets.closeAtOnce = null;

    open();

    expect(sockets.listeners).toHaveLength(2);
  });
  it.each(["lost", "unreachable"] as const)(
    "checks the server often in the minute after a socket closed as %s, then every two minutes or so for as long as it is gone",
    (why) => {
      open();
      sockets.last.closed(why, null);
      const counted = [checks];

      for (const wait of [
        1_999,
        1,
        5_000,
        5_000,
        5_000,
        5_000,
        10_000,
        10_000,
        10_000,
        MINUTE_MS,
        2 * MINUTE_MS,
        10 * MINUTE_MS,
        60 * MINUTE_MS,
      ]) {
        vi.advanceTimersByTime(wait);
        counted.push(checks);
      }

      expect(counted).toEqual([1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 46]);
    },
  );

  it("spreads each check that follows the first by a fifth on each side, so a restarted server does not meet every device at once", () => {
    vi.mocked(Math.random).mockReturnValueOnce(0).mockReturnValueOnce(1);
    open();
    sockets.last.closed("lost", null);
    const counted = [checks];

    for (const wait of [1_599, 1, 5_999, 1]) {
      vi.advanceTimersByTime(wait);
      counted.push(checks);
    }

    expect(counted).toEqual([1, 1, 2, 2, 3]);
  });

  it("says it is reconnecting from a closure until a socket hears the server", () => {
    const seen = [pokes.reconnecting(ORG)];
    open();
    seen.push(pokes.reconnecting(ORG));
    sockets.last.closed("lost", null);
    seen.push(pokes.reconnecting(ORG));
    open();
    seen.push(pokes.reconnecting(ORG));
    sockets.last.poke(5);
    seen.push(pokes.reconnecting(ORG));

    expect(seen).toEqual([false, false, true, true, false]);
  });

  it("says it no longer hears the server once three checks went without it, until a socket hears it", () => {
    const seen = [pokes.hears(ORG)];
    open();
    sockets.last.closed("lost", null);
    seen.push(pokes.hears(ORG));
    vi.advanceTimersByTime(2_000);
    seen.push(pokes.hears(ORG));
    vi.advanceTimersByTime(5_000);
    seen.push(pokes.hears(ORG));
    open();
    seen.push(pokes.hears(ORG));
    sockets.last.poke(5);
    seen.push(pokes.hears(ORG));

    expect(seen).toEqual([true, true, true, false, false, true]);
  });

  it("tells the first word of a socket from the changes that follow", () => {
    const heard: boolean[] = [];
    pokes.open(ORG, (firstHeard) => heard.push(firstHeard));

    sockets.last.poke(5);
    sockets.last.poke(5);
    sockets.last.poke(6);

    expect(heard).toEqual([true, false, false]);
  });

  it("stops checking once a socket it reopened hears the server", () => {
    open();
    sockets.last.closed("lost", null);
    open();
    sockets.last.poke(5);

    vi.advanceTimersByTime(10 * MINUTE_MS);

    expect(checks).toBe(1);
  });

  it("keeps checking when the socket it reopened closes before it hears the server", () => {
    open();
    sockets.last.closed("lost", null);
    open();
    sockets.last.closed("unreachable", null);

    vi.advanceTimersByTime(2_000);

    expect(checks).toBe(2);
  });

  it("waits what the Retry-After of a refusal names before the next check, then goes on as before", () => {
    open();
    sockets.last.closed("lost", null);
    open();
    sockets.last.closed("refused", 20_000);
    const counted = [checks];

    for (const wait of [19_999, 1, 5_000]) {
      vi.advanceTimersByTime(wait);
      counted.push(checks);
    }

    expect(counted).toEqual([1, 1, 2, 3]);
  });

  it("never moves the next check earlier when a Retry-After names a shorter wait than the series", () => {
    open();
    sockets.last.closed("lost", null);
    open();
    sockets.last.closed("refused", 1_000);
    const counted = [checks];

    for (const wait of [1_999, 1]) {
      vi.advanceTimersByTime(wait);
      counted.push(checks);
    }

    expect(counted).toEqual([1, 1, 2]);
  });

  it("waits two minutes at most, whatever a Retry-After names", () => {
    open();
    sockets.last.closed("lost", null);
    open();
    sockets.last.closed("refused", 60 * MINUTE_MS);

    vi.advanceTimersByTime(2 * MINUTE_MS);

    expect(checks).toBe(2);
  });

  it("stops checking once it is closed", () => {
    open();
    sockets.last.closed("lost", null);

    pokes.close(ORG);
    vi.advanceTimersByTime(10 * MINUTE_MS);

    expect(checks).toBe(1);
  });

  it("starts a new series when the server restarts again after a series that ended on a socket hearing it", () => {
    open();
    sockets.last.closed("lost", null);
    open();
    sockets.last.poke(5);
    vi.advanceTimersByTime(2_000);
    const afterFirst = checks;

    sockets.last.closed("lost", null);
    open();
    vi.advanceTimersByTime(2_000);

    expect([afterFirst, checks]).toEqual([1, 3]);
  });

  it("starts a new series at each cut of a connection that worked in between, however far the one before had gone", () => {
    open();
    sockets.last.closed("lost", null);
    vi.advanceTimersByTime(3 * MINUTE_MS);
    const counted: number[] = [];

    for (const held of [2_000, 30_000]) {
      open();
      sockets.last.poke(5);
      vi.advanceTimersByTime(held);
      const before = checks;
      sockets.last.closed("lost", null);
      counted.push(checks - before);
      vi.advanceTimersByTime(2_000);
      counted.push(checks - before);
    }

    expect(counted).toEqual([1, 2, 1, 2]);
  });

  it("keeps the pace of a long series when the server drops each socket before it held two seconds", () => {
    open();
    sockets.last.closed("lost", null);
    vi.advanceTimersByTime(3 * MINUTE_MS);
    const before = checks;

    for (let dropped = 0; dropped < 10; dropped += 1) {
      open();
      sockets.last.poke(5);
      vi.advanceTimersByTime(1_999);
      sockets.last.closed("lost", null);
    }

    expect(checks - before).toBe(0);
  });

  it("does not end a series on a socket that is open when a check is due but is dropped before it held two seconds", () => {
    open();
    sockets.last.closed("lost", null);
    const counted: number[] = [];

    for (const wait of [1_000, 4_500, 4_500, 4_500]) {
      vi.advanceTimersByTime(wait);
      open();
      sockets.last.poke(5);
      vi.advanceTimersByTime(1_500);
      sockets.last.closed("lost", null);
      counted.push(checks);
    }

    expect(counted).toEqual([1, 2, 3, 4]);
  });

  it("starts a new series when a socket that heard a change closes as lost", () => {
    open();
    sockets.last.closed("lost", null);
    open();
    sockets.last.poke(5);
    sockets.last.poke(6);
    sockets.last.closed("lost", null);

    vi.advanceTimersByTime(2_000);

    expect(checks).toBe(3);
  });
});
