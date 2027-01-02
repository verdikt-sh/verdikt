import {
  LONGEST_TURN_WAIT_MS,
  SLOW_LANE_CONNECTIONS,
  SlowLaneService,
} from "@repo/core/modules/database/services/slow-lane/slow-lane.service";
import { describe, expect, it, vi } from "vitest";

class FakePool {
  public opened = 0;

  public held = 0;

  public mostHeld = 0;

  public open(): Promise<{ release: () => void }> {
    this.opened += 1;
    this.held += 1;
    this.mostHeld = Math.max(this.mostHeld, this.held);
    return Promise.resolve({
      release: () => {
        this.held -= 1;
      },
    });
  }
}

function deskOf(lane: SlowLaneService) {
  const pool = new FakePool();
  const connect = () => lane.connect(() => pool.open());
  const read = (signal: AbortSignal | null = null) =>
    lane.run(signal, () => connect());
  const fill = () =>
    Promise.all(Array.from({ length: SLOW_LANE_CONNECTIONS }, () => read()));
  return { pool, connect, read, fill };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

describe("SlowLaneService", () => {
  it("holds a few connections at a time, however many the slow reads ask for", async () => {
    const lane = new SlowLaneService();
    const { pool, connect } = deskOf(lane);
    const query = async () => {
      const connection = await connect();
      await settle();
      connection.release();
    };

    await lane.run(null, () => Promise.all(Array.from({ length: 18 }, query)));

    expect(pool.opened).toBe(18);
    expect(pool.mostHeld).toBe(SLOW_LANE_CONNECTIONS);
    expect(pool.held).toBe(0);
  });

  it("never makes the other reads wait", async () => {
    const lane = new SlowLaneService();
    const { connect, fill } = deskOf(lane);
    await fill();

    await expect(connect()).resolves.toBeDefined();
  });

  it("ends the page that came first before it goes on with the next one", async () => {
    const lane = new SlowLaneService();
    const { connect, fill } = deskOf(lane);
    const [held] = await fill();
    const served: string[] = [];
    const ask = async (name: string) => {
      await connect();
      served.push(name);
    };
    const firstAnswer = Promise.withResolvers<undefined>();
    void lane.run(null, async () => {
      await firstAnswer.promise;
      await ask("the last query of the first page");
    });
    void lane.run(null, () => ask("the next page"));

    firstAnswer.resolve(undefined);
    await settle();
    held?.release();
    await settle();

    expect(served).toEqual(["the last query of the first page"]);
  });

  it("drops what a reader who left still had to ask", async () => {
    const lane = new SlowLaneService();
    const { pool, read, fill } = deskOf(lane);
    const [held] = await fill();
    const reader = new AbortController();
    const left = new Error("the reader left");
    const waiting = [read(reader.signal), read(reader.signal)];
    const stays = read();

    reader.abort(left);

    await expect(Promise.allSettled(waiting)).resolves.toEqual([
      { status: "rejected", reason: left },
      { status: "rejected", reason: left },
    ]);
    await expect(read(reader.signal)).rejects.toBe(left);
    held?.release();
    await expect(stays).resolves.toBeDefined();
    expect(pool.opened).toBe(SLOW_LANE_CONNECTIONS + 1);
  });

  it("gives the place back when the reader leaves after its turn came", async () => {
    const lane = new SlowLaneService();
    const { read, fill } = deskOf(lane);
    const [held] = await fill();
    const reader = new AbortController();
    const waiting = read(reader.signal);

    held?.release();
    reader.abort();
    (await waiting).release();

    await expect(read()).resolves.toBeDefined();
  });

  it("fails a read that waits for a second connection while it holds one, and serves the next", async () => {
    vi.useFakeTimers();
    try {
      const lane = new SlowLaneService();
      const { connect, read } = deskOf(lane);
      const blocksItself = async () => {
        const transaction = await connect();
        try {
          await connect();
        } finally {
          transaction.release();
        }
      };
      const reads = Promise.allSettled(
        Array.from({ length: SLOW_LANE_CONNECTIONS }, () =>
          lane.run(null, blocksItself),
        ),
      );

      await vi.advanceTimersByTimeAsync(LONGEST_TURN_WAIT_MS);

      expect(await reads).toContainEqual({
        status: "rejected",
        reason: expect.objectContaining({
          message: expect.stringContaining("while it holds one"),
        }),
      });
      await expect(read()).resolves.toBeDefined();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives the place back when no connection opens", async () => {
    const lane = new SlowLaneService();
    const refused = new Error("connect ECONNREFUSED");
    const open = vi.fn(() => Promise.reject(refused));

    const reads = await Promise.allSettled(
      Array.from({ length: SLOW_LANE_CONNECTIONS * 3 }, () =>
        lane.run(null, () => lane.connect(open)),
      ),
    );

    expect(reads.every(({ status }) => status === "rejected")).toBe(true);
    expect(open).toHaveBeenCalledTimes(SLOW_LANE_CONNECTIONS * 3);
    const { fill } = deskOf(lane);
    await expect(fill()).resolves.toHaveLength(SLOW_LANE_CONNECTIONS);
  });
});
