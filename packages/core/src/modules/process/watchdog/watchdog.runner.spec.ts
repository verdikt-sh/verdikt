import { PassThrough } from "node:stream";

import type { ProcessTree } from "@repo/core/libs/process/process-tree";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { WatchdogRunner } from "@repo/core/modules/process/watchdog/watchdog.runner";
import { afterEach, describe, expect, it, vi } from "vitest";

const STARTED_AT = 100;

interface RowInput {
  pid: number;
  ppid?: number;
  pgid?: number;
  startedAtSeconds: number;
}

function row(
  pid: number,
  parent: { ppid: number; pgid: number } | null = null,
): RowInput {
  return { pid, ...parent, startedAtSeconds: STARTED_AT };
}

function tree(pid: number): ProcessTree {
  return { root: { pid, startedAtSeconds: STARTED_AT }, members: [] };
}

function harness({
  rows,
  stubborn = [],
  immortal = [],
  tableFailures = 0,
  graceMs = 30,
}: {
  rows: RowInput[];
  stubborn?: number[];
  immortal?: number[];
  tableFailures?: number;
  graceMs?: number;
}) {
  const fake = new FakeProcessAdapter();
  for (const input of rows) {
    fake.addRow(input);
  }
  for (const pid of stubborn) {
    fake.stubborn.add(pid);
  }
  for (const pid of immortal) {
    fake.unkillable.add(pid);
  }
  const input = new PassThrough();
  const logs: string[] = [];
  const exited = Promise.withResolvers<number>();
  const afterSignals = new Map<number, () => void>();
  let parent = 77;
  let failuresLeft = tableFailures;
  let afterReads: { left: number; act: () => void } | null = null;
  const runner = new WatchdogRunner(
    {
      readTable: () => {
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          return Promise.reject(new Error("EAGAIN"));
        }
        if (afterReads !== null) {
          afterReads.left -= 1;
          if (afterReads.left === 0) {
            afterReads.act();
          }
        }
        return fake.readTable();
      },
      signal: (target, signal) => {
        const outcome = fake.signal(target, signal);
        afterSignals.get(fake.signals.length)?.();
        return outcome;
      },
      selfPid: () => fake.selfPid(),
    },
    {
      input,
      readParentPid: () => parent,
      log: (message) => logs.push(message),
      exit: (code) => {
        exited.resolve(code);
      },
      parentPollMs: 5,
      graceMs,
      killWaitMs: 30,
      pollMs: 2,
      tableRetryMs: 1,
    },
  );
  runner.run();
  return {
    input,
    sent: fake.signals,
    logs,
    exited: exited.promise,
    table: () => fake.rows,
    self: fake.selfPid(),
    add: (added: RowInput) => fake.addRow(added),
    remove: (pid: number) => {
      fake.remove(pid);
    },
    afterSignal: (count: number, act: () => void) => {
      afterSignals.set(count, act);
    },
    afterTableReads: (left: number, act: () => void) => {
      afterReads = { left, act };
    },
    loseParent() {
      parent = 1;
    },
    send: (trees: ProcessTree[]) =>
      input.write(`${JSON.stringify({ trees })}\n`),
  };
}

describe("WatchdogRunner", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does nothing while the link is open, however long", async () => {
    const test = harness({ rows: [row(10)] });
    test.send([tree(10)]);

    await new Promise((resolve) => {
      setTimeout(resolve, 40);
    });

    expect(test.sent).toEqual([]);
    test.input.end();
    await test.exited;
  });

  it("stops the last list it was sent when the link closes, then quits", async () => {
    const test = harness({
      rows: [row(10), row(11, { ppid: 10, pgid: 10 }), row(20)],
    });
    test.send([tree(20)]);
    test.send([tree(10)]);

    test.input.end();

    await expect(test.exited).resolves.toBe(0);
    expect(test.sent).toEqual([{ target: { pgid: 10 }, signal: "SIGTERM" }]);
    expect(test.table().map((entry) => entry.pid)).toEqual([test.self, 20]);
  });

  it("also stops them when its parent changes without the link closing", async () => {
    const test = harness({ rows: [row(10)] });
    test.send([tree(10)]);

    test.loseParent();

    await expect(test.exited).resolves.toBe(0);
    expect(test.table().map((entry) => entry.pid)).toEqual([test.self]);
  });

  it("kills what ignores SIGTERM after the grace", async () => {
    const test = harness({ rows: [row(10)], stubborn: [10] });
    test.send([tree(10)]);

    test.input.end();
    await test.exited;

    expect(test.sent.map((entry) => entry.signal)).toEqual([
      "SIGTERM",
      "SIGKILL",
    ]);
  });

  it("logs what it could not confirm gone", async () => {
    const test = harness({ rows: [row(10)], immortal: [10] });
    test.send([tree(10)]);

    test.input.end();

    await expect(test.exited).resolves.toBe(0);
    expect(test.logs.at(-1)).toBe("1 processes could not be confirmed gone");
  });

  it("does not signal a pid reused by another process", async () => {
    const test = harness({
      rows: [{ pid: 10, startedAtSeconds: 500 }],
    });
    test.send([tree(10)]);

    test.input.end();
    await test.exited;

    expect(test.sent).toEqual([]);
  });

  it("reads a list that arrives in pieces", async () => {
    const test = harness({ rows: [row(10)] });
    const message = `${JSON.stringify({ trees: [tree(10)] })}\n`;
    test.input.write(message.slice(0, 20));
    test.input.write(message.slice(20));

    test.input.end();
    await test.exited;

    expect(test.logs.filter((line) => line.includes("unreadable"))).toEqual([]);
    expect(test.sent).toEqual([{ target: { pgid: 10 }, signal: "SIGTERM" }]);
  });

  it("also stops them when the link breaks without ending", async () => {
    const test = harness({ rows: [row(10)] });
    test.send([tree(10)]);
    await new Promise((resolve) => setImmediate(resolve));

    test.input.destroy(new Error("broken pipe"));

    await expect(test.exited).resolves.toBe(0);
    expect(test.table().map((entry) => entry.pid)).toEqual([test.self]);
  });

  it("does not kill a process that ends within its grace", async () => {
    const test = harness({
      rows: [row(10)],
      stubborn: [10],
      graceMs: 60_000,
    });
    test.send([tree(10)]);
    test.afterSignal(1, () => {
      test.afterTableReads(5, () => {
        test.remove(10);
      });
    });

    test.input.end();

    await expect(test.exited).resolves.toBe(0);
    expect(test.sent.map((entry) => entry.signal)).toEqual(["SIGTERM"]);
  });

  it("kills a child it found under a root that obeyed", async () => {
    const test = harness({
      rows: [row(10), row(11, { ppid: 10, pgid: 11 })],
      stubborn: [11],
    });
    test.send([tree(10)]);

    test.input.end();
    await test.exited;

    expect(test.table().map((entry) => entry.pid)).toEqual([test.self]);
    expect(test.logs).toEqual(["link closed: stopping 1 process trees"]);
  });

  it("stops what a root leaves in its group as it obeys", async () => {
    const test = harness({ rows: [row(10)] });
    test.send([tree(10)]);
    test.afterSignal(1, () => {
      test.add(row(12, { ppid: 1, pgid: 10 }));
    });

    test.input.end();
    await test.exited;

    expect(test.table().map((entry) => entry.pid)).toEqual([test.self]);
  });

  it.each([
    "null",
    "7",
    "{}",
    '{"trees":7}',
    '{"trees":[null]}',
    '{"trees":[{"root":null,"members":[]}]}',
    '{"trees":[{"root":{"pid":10},"members":[]}]}',
    '{"trees":[{"root":{"startedAtSeconds":100},"members":[]}]}',
    '{"trees":[{"root":{"pid":10,"startedAtSeconds":100}}]}',
    '{"trees":[{"root":{"pid":10,"startedAtSeconds":100},"members":[7]}]}',
    '{"trees":[{"root":{"pid":20,"startedAtSeconds":100},"members":[]},{}]}',
  ])("keeps the previous list over %s", async (line) => {
    const test = harness({ rows: [row(10), row(20)] });
    test.send([tree(10)]);
    test.input.write(`${line}\n`);

    test.input.end();

    await expect(test.exited).resolves.toBe(0);
    expect(test.sent).toEqual([{ target: { pgid: 10 }, signal: "SIGTERM" }]);
  });

  it("ignores a message it cannot read and keeps the previous list", async () => {
    const test = harness({ rows: [row(10)] });
    test.send([tree(10)]);
    test.input.write('{"trees":[{"root":"nope"}]}\n');

    test.input.end();
    await test.exited;

    expect(test.logs[0]).toContain("unreadable");
    expect(test.sent).toEqual([{ target: { pgid: 10 }, signal: "SIGTERM" }]);
  });

  it("keeps trying when the process table cannot be read for a while", async () => {
    const test = harness({ rows: [row(10)], tableFailures: 5 });
    test.send([tree(10)]);

    test.input.end();

    await expect(test.exited).resolves.toBe(0);
    expect(test.table().map((entry) => entry.pid)).toEqual([test.self]);
  });

  it("says so when the process table never comes back", async () => {
    const test = harness({ rows: [row(10)], tableFailures: 1000 });
    test.send([tree(10)]);

    test.input.end();

    await expect(test.exited).resolves.toBe(1);
    expect(test.logs.at(-1)).toContain("could not finish");
  });

  it("quits at once with nothing to stop", async () => {
    const test = harness({ rows: [] });

    test.input.end();

    await expect(test.exited).resolves.toBe(0);
    expect(test.sent).toEqual([]);
  });
});
