import { EventLoopPace } from "@repo/core/libs/async/event-loop-pace";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LONGEST_MS = 8;

describe("EventLoopPace", () => {
  let now: number;
  let turns: number;
  let isOn: boolean;

  beforeEach(() => {
    now = 0;
    turns = 0;
    isOn = true;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const turn = () => {
      turns += 1;
      if (isOn) {
        setImmediate(turn);
      }
    };
    setImmediate(turn);
  });

  afterEach(() => {
    isOn = false;
    vi.restoreAllMocks();
  });

  it("goes on at once while the work is short", async () => {
    const pace = new EventLoopPace(LONGEST_MS);
    for (let step = 0; step < LONGEST_MS; step += 1) {
      await pace.breathe();
      now += 1;
    }

    expect(turns).toBe(0);
  });

  it("leaves a turn to other work once the time is spent, then starts again", async () => {
    const pace = new EventLoopPace(LONGEST_MS);
    now += LONGEST_MS;
    await pace.breathe();
    const after = turns;
    await pace.breathe();

    expect(after).toBeGreaterThan(0);
    expect(turns).toBe(after);
  });

  it("gives a turn of its own to each of the works that share it", async () => {
    const pace = new EventLoopPace(LONGEST_MS);
    now += LONGEST_MS;
    const at = await Promise.all(
      [1, 2, 3].map(async () => {
        await pace.breathe();
        return turns;
      }),
    );

    expect(new Set(at).size).toBe(3);
  });
});
