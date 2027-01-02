import type {
  ProcessSignal,
  ProcessTree,
} from "@repo/core/libs/process/process-tree";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { DEFAULT_PROCESS_TIMINGS } from "@repo/core/modules/process/services/process-launch/process-launch.config";
import {
  ProcessReaperService,
  type ReapOptions,
} from "@repo/core/modules/process/services/process-reaper/process-reaper.service";
import { describe, expect, it } from "vitest";

const TIMES = { graceMs: 20, killWaitMs: 20, pollMs: 2 };
const HANGING_UP: ReapOptions = { ...TIMES, hangupMs: 20 };
const NOT_HANGING_UP: ReapOptions = { ...TIMES, hangupMs: null };

function started(): { port: FakeProcessAdapter; tree: ProcessTree } {
  const port = new FakeProcessAdapter();
  const row = port.addRow({ pid: 7000, ppid: 1, pgid: 7000 });
  const child = port.addRow({ pid: 7001, ppid: 7000, pgid: 7000 });
  return {
    port,
    tree: {
      root: { pid: row.pid, startedAtSeconds: row.startedAtSeconds },
      members: [{ pid: child.pid, startedAtSeconds: child.startedAtSeconds }],
    },
  };
}

function signalsOf(port: FakeProcessAdapter): string[] {
  return port.signals.map(
    ({ target, signal }) =>
      `${signal} ${"pid" in target ? `pid ${String(target.pid)}` : `group ${String(target.pgid)}`}`,
  );
}

function reaperOf(port: FakeProcessAdapter): ProcessReaperService {
  return new ProcessReaperService(port, DEFAULT_PROCESS_TIMINGS);
}

function onSignal(
  port: FakeProcessAdapter,
  { sent: wanted, react }: { sent: ProcessSignal; react: () => void },
): void {
  const signal = port.signal.bind(port);
  let isDone = false;
  port.signal = (target, sent) => {
    const outcome = signal(target, sent);
    if (sent === wanted && !isDone) {
      isDone = true;
      react();
    }
    return outcome;
  };
}

function signalsWith(port: FakeProcessAdapter, wanted: string): string[] {
  return signalsOf(port).filter((sent) => sent.startsWith(wanted));
}

describe("ProcessReaperService", () => {
  it("hangs up the whole tree first, and stops there when the tree obeys", async () => {
    const { port, tree } = started();

    const { outcome } = await new ProcessReaperService(
      port,
      DEFAULT_PROCESS_TIMINGS,
    ).reap(tree, HANGING_UP);

    expect(outcome).toBe("killed");
    expect(signalsOf(port)).toEqual(["SIGHUP group 7000"]);
  });

  it("stops politely, then kills, a tree that ignores the hang-up", async () => {
    const { port, tree } = started();
    port.stubborn.add(7000);
    port.stubborn.add(7001);

    const { outcome } = await new ProcessReaperService(
      port,
      DEFAULT_PROCESS_TIMINGS,
    ).reap(tree, HANGING_UP);

    expect(outcome).toBe("killed");
    expect(signalsOf(port)).toEqual([
      "SIGHUP group 7000",
      "SIGTERM group 7000",
      "SIGKILL group 7000",
    ]);
  });

  it("reaches a child that left for a group of its own at each step, by its pid until it is a member", async () => {
    const { port, tree } = started();
    port.remove(7001);
    port.addRow({ pid: 7001, ppid: 7000, pgid: 7001 });
    port.stubborn.add(7000);
    port.stubborn.add(7001);

    await new ProcessReaperService(port, DEFAULT_PROCESS_TIMINGS).reap(
      { root: tree.root, members: [] },
      HANGING_UP,
    );

    expect(signalsOf(port)).toEqual([
      "SIGHUP group 7000",
      "SIGHUP pid 7001",
      "SIGTERM group 7000",
      "SIGTERM group 7001",
      "SIGKILL group 7000",
      "SIGKILL group 7001",
    ]);
  });

  it("starts with the polite stop when it is not asked to hang up", async () => {
    const { port, tree } = started();
    port.stubborn.add(7000);
    port.stubborn.add(7001);

    await new ProcessReaperService(port, DEFAULT_PROCESS_TIMINGS).reap(
      tree,
      NOT_HANGING_UP,
    );

    expect(signalsOf(port)).toEqual([
      "SIGTERM group 7000",
      "SIGKILL group 7000",
    ]);
  });

  it("does not kill a process that ends within its grace", async () => {
    const { port, tree } = started();
    port.stubborn.add(7000);
    port.remove(7001);
    setTimeout(() => {
      port.remove(7000);
    }, 10);

    const { outcome } = await reaperOf(port).reap(tree, {
      ...NOT_HANGING_UP,
      graceMs: 5000,
    });

    expect(outcome).toBe("killed");
    expect(signalsOf(port)).toEqual(["SIGTERM group 7000"]);
  });

  it("kills the only process left once its grace is over, and not before", async () => {
    const { port, tree } = started();
    port.stubborn.add(7001);
    const startedAt = performance.now();
    const killedAfter: number[] = [];
    const signal = port.signal.bind(port);
    port.signal = (target, sent) => {
      if (sent === "SIGKILL") killedAfter.push(performance.now() - startedAt);
      return signal(target, sent);
    };

    const { outcome } = await reaperOf(port).reap(tree, HANGING_UP);

    expect(outcome).toBe("killed");
    expect(signalsOf(port)).toEqual([
      "SIGHUP group 7000",
      "SIGTERM group 7000",
      "SIGKILL group 7000",
    ]);
    expect(killedAfter[0]).toBeGreaterThanOrEqual(
      TIMES.graceMs + (HANGING_UP.hangupMs ?? 0),
    );
  });

  it("gives back a tree it could not confirm gone, with every process it found", async () => {
    const { port, tree } = started();
    port.unkillable.add(7000);
    port.unkillable.add(7001);

    await expect(
      reaperOf(port).reap({ root: tree.root, members: [] }, NOT_HANGING_UP),
    ).resolves.toEqual({ outcome: "unconfirmed", tree });
  });

  it.each([
    { title: "after the first read", reads: 1, options: NOT_HANGING_UP },
    { title: "during the hang-up", reads: 2, options: HANGING_UP },
  ])(
    "confirms nothing when the table goes away $title, and gives back what it found",
    async ({ reads, options }) => {
      const { port, tree } = started();
      port.unkillable.add(7000);
      port.unkillable.add(7001);
      const readTable = port.readTable.bind(port);
      let left = reads;
      port.readTable = () => {
        left -= 1;
        return left < 0 ? Promise.reject(new Error("no table")) : readTable();
      };

      await expect(
        reaperOf(port).reap({ root: tree.root, members: [] }, options),
      ).resolves.toEqual({ outcome: "unconfirmed", tree });
    },
  );

  it.each(["SIGHUP", "SIGTERM", "SIGKILL"])(
    "gives back a child born after %s, even when the table goes away at the next step",
    async (last) => {
      const { port, tree } = started();
      for (const pid of [7000, 7001, 7002]) port.unkillable.add(pid);
      const signal = port.signal.bind(port);
      let isBorn = false;
      port.signal = (target, sent) => {
        if (isBorn) port.tableFailure = "no table";
        if (sent === last && !isBorn) {
          port.addRow({ pid: 7002, ppid: 7000, pgid: 7002 });
          isBorn = true;
        }
        return signal(target, sent);
      };

      const { outcome, tree: left } = await reaperOf(port).reap(
        tree,
        HANGING_UP,
      );

      expect(outcome).toBe("unconfirmed");
      expect(left.members.map((member) => member.pid)).toEqual([7001, 7002]);
    },
  );

  it("stops what a process leaves in its group as it obeys, but not a group another program took", async () => {
    const { port, tree } = started();
    port.remove(7001);
    const signal = port.signal.bind(port);
    port.signal = (target, sent) => {
      const outcome = signal(target, sent);
      if (port.signals.length === 1) {
        port.addRow({ pid: 7002, ppid: 1, pgid: 7000 });
      }
      if (port.signals.length === 2) {
        port.addRow({ pid: 7000, startedAtSeconds: port.now + 1 });
        port.addRow({
          pid: 7003,
          ppid: 7000,
          pgid: 7000,
          startedAtSeconds: port.now + 1,
        });
      }
      return outcome;
    };

    const { outcome } = await reaperOf(port).reap(tree, NOT_HANGING_UP);

    expect(outcome).toBe("killed");
    expect(signalsOf(port)).toEqual([
      "SIGTERM group 7000",
      "SIGKILL group 7000",
    ]);
    expect(port.rows.map((row) => row.pid)).toEqual([4242, 7000, 7003]);
  });

  it("signals nothing of a pid whose start time changed", async () => {
    const { port, tree } = started();
    port.remove(7000);
    port.remove(7001);
    port.addRow({ pid: 7000, ppid: 1, startedAtSeconds: port.now + 100 });

    const { outcome } = await new ProcessReaperService(
      port,
      DEFAULT_PROCESS_TIMINGS,
    ).reap(tree, HANGING_UP);

    expect(outcome).toBe("dead");
    expect(port.signals).toEqual([]);
  });

  describe("what the hang-up waits for", () => {
    const ENDLESS: ReapOptions = { ...TIMES, hangupMs: 600_000 };
    const LEFT = 7009;

    function startedWithOrphan(): {
      port: FakeProcessAdapter;
      tree: ProcessTree;
    } {
      const { port, tree } = started();
      const orphan = port.addRow({ pid: LEFT, ppid: 1, pgid: LEFT });
      port.stubborn.add(LEFT);
      const { pid, startedAtSeconds } = orphan;
      return {
        port,
        tree: {
          ...tree,
          members: [...tree.members, { pid, startedAtSeconds }],
        },
      };
    }

    it("goes on to the polite stop once only orphans are left", async () => {
      const { port, tree } = startedWithOrphan();

      const { outcome } = await reaperOf(port).reap(tree, ENDLESS);

      expect(outcome).toBe("killed");
      expect(signalsOf(port)).toEqual([
        "SIGHUP group 7000",
        "SIGHUP group 7009",
        "SIGTERM group 7009",
        "SIGKILL group 7009",
      ]);
    });

    it("gives an orphan its whole grace after the polite stop", async () => {
      const { port, tree } = startedWithOrphan();
      onSignal(port, {
        sent: "SIGTERM",
        react: () => {
          setTimeout(() => {
            port.remove(LEFT);
          }, 10);
        },
      });

      const { outcome } = await reaperOf(port).reap(tree, {
        ...ENDLESS,
        graceMs: 600_000,
      });

      expect(outcome).toBe("killed");
      expect(signalsWith(port, "SIGKILL")).toEqual([]);
    });

    it.each([
      { title: "a root slow to end", slow: 7000 },
      {
        title: "the agent a wrapper started, once the wrapper ended",
        slow: 7001,
      },
    ])("waits for $title, beside an orphan", async ({ slow }) => {
      const { port, tree } = startedWithOrphan();
      port.stubborn.add(slow);
      const sentBefore: string[][] = [];
      onSignal(port, {
        sent: "SIGHUP",
        react: () => {
          setTimeout(() => {
            sentBefore.push(signalsWith(port, "SIGTERM"));
            port.remove(slow);
          }, 30);
        },
      });

      await reaperOf(port).reap(tree, ENDLESS);

      expect(sentBefore).toEqual([[]]);
      expect(signalsWith(port, "SIGTERM")).toEqual(["SIGTERM group 7009"]);
    });

    it("waits for a child of the root in a group of its own", async () => {
      const { port, tree } = startedWithOrphan();
      port.remove(7001);
      port.addRow({ pid: 7001, ppid: 7000, pgid: 7001 });
      port.stubborn.add(7001);
      const sentBefore: string[][] = [];
      onSignal(port, {
        sent: "SIGHUP",
        react: () => {
          setTimeout(() => {
            sentBefore.push(signalsWith(port, "SIGTERM"));
            port.remove(7001);
          }, 30);
        },
      });

      await reaperOf(port).reap(tree, ENDLESS);

      expect(sentBefore).toEqual([[]]);
    });

    it("waits for what the agent starts to save its state as it is hung up", async () => {
      const { port, tree } = startedWithOrphan();
      const sentBefore: string[][] = [];
      onSignal(port, {
        sent: "SIGHUP",
        react: () => {
          port.addRow({ pid: 7002, ppid: 1, pgid: 7000 });
          setTimeout(() => {
            sentBefore.push(signalsWith(port, "SIGTERM"));
            port.remove(7002);
          }, 30);
        },
      });

      await reaperOf(port).reap(tree, ENDLESS);

      expect(sentBefore).toEqual([[]]);
    });

    it("waits the whole hang-up when the root ended before it, since an orphan may then be the agent", async () => {
      const { port, tree } = startedWithOrphan();
      port.remove(7000);
      port.remove(7001);
      const startedAt = performance.now();
      const termedAfter: number[] = [];
      onSignal(port, {
        sent: "SIGTERM",
        react: () => {
          termedAfter.push(performance.now() - startedAt);
        },
      });

      await reaperOf(port).reap(tree, HANGING_UP);

      expect(termedAfter[0]).toBeGreaterThanOrEqual(HANGING_UP.hangupMs ?? 0);
    });

    it("never signals the process that took the pid of the root meanwhile", async () => {
      const { port, tree } = startedWithOrphan();
      onSignal(port, {
        sent: "SIGHUP",
        react: () => {
          port.addRow({ pid: 7000, startedAtSeconds: port.now + 1 });
        },
      });

      await reaperOf(port).reap(tree, ENDLESS);

      expect(signalsWith(port, "SIGTERM")).toEqual(["SIGTERM group 7009"]);
      expect(port.rows.map((row) => row.pid)).toEqual([4242, 7000]);
    });
  });

  it("gives a reap the grace it is asked for, with the module's kill wait and poll", () => {
    const reaper = new ProcessReaperService(new FakeProcessAdapter(), {
      ...DEFAULT_PROCESS_TIMINGS,
      killWaitMs: 7,
      pollMs: 3,
    });

    expect(reaper.optionsOf(40)).toEqual({
      hangupMs: null,
      graceMs: 40,
      killWaitMs: 7,
      pollMs: 3,
    });
    expect(reaper.optionsOf(40, 15)).toMatchObject({ hangupMs: 15 });
  });
});
