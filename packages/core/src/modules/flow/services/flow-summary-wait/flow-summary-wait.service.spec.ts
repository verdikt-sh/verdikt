import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FlowSummaryWaitService,
  type SummaryCheckTurn,
} from "@repo/core/modules/flow/services/flow-summary-wait/flow-summary-wait.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it } from "vitest";

const SESSION = "session-1";

describe("FlowSummaryWaitService", () => {
  let clock: FakeClockAdapter;
  let waits: FlowSummaryWaitService;
  let turns: SummaryCheckTurn[];

  beforeEach(() => {
    clock = new FakeClockAdapter();
    waits = new FlowSummaryWaitService(new ClockService(clock));
    turns = [];
  });

  function waitsAgain(): void {
    waits.checksLater(SESSION, (turn) => {
      turns.push(turn);
      return Promise.resolve();
    });
  }

  it("says the wait is over once its bound is reached, however many checks it took", () => {
    waitsAgain();
    clock.advance(1000);
    waitsAgain();
    clock.advance(9000);

    expect(turns.map(({ waited }) => waited)).toEqual([false, true]);
  });

  it("does not mistake the check of an earlier wait for one of the wait that replaced it", () => {
    waitsAgain();
    clock.advance(1000);
    const earlier = turns[0]?.token ?? Symbol("none");
    waits.over(SESSION);
    waitsAgain();

    expect(waits.isCurrent(SESSION, earlier)).toBe(false);
  });

  it("checks once when a wait is asked for twice before its check", () => {
    waitsAgain();
    waitsAgain();
    clock.advance(1000);

    expect(turns).toHaveLength(1);
  });

  it("waits for nothing more once the app stops", () => {
    waitsAgain();
    waits.onModuleDestroy();
    waitsAgain();
    clock.advance(20_000);

    expect(turns).toEqual([]);
  });

  it("reads one last time even when a check fired just before put the wait off again", async () => {
    let first = true;
    const check = (turn: SummaryCheckTurn): Promise<void> => {
      if (first) {
        first = false;
        waits.checksLater(SESSION, check);
      } else if (waits.isCurrent(SESSION, turn.token)) {
        turns.push(turn);
        waits.over(SESSION);
      }
      return Promise.resolve();
    };
    waits.checksLater(SESSION, check);

    await waits.checksLast(SESSION);

    expect(turns.map(({ waited }) => waited)).toEqual([true]);
  });
});
