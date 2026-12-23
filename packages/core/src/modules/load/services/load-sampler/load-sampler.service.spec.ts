import type { MinuteSamples } from "@repo/core/modules/load/domain/load.types";
import type { ProcessSnapshot } from "@repo/core/modules/process/process.service";
import {
  bootLoad,
  LOAD_APP_ROOT,
  type LoadBed,
} from "@repo/core/test-utils/load-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const START = 1000;
const SAMPLE_MS = 10_000;
const NS_PER_MS = 1_000_000;
const MIB = 1024 * 1024;

const TASK = "task-a";
const REPO = "repo-1";

function row(pid: number, ppid = 1): ProcessSnapshot["rows"][number] {
  return { pid, ppid, pgid: pid, startedAtSeconds: START, isZombie: false };
}

const SNAPSHOT: ProcessSnapshot = {
  rows: [row(LOAD_APP_ROOT), row(101, LOAD_APP_ROOT), row(200), row(300)],
  owned: [
    {
      owner: { kind: "session", id: "session-a" },
      members: [{ pid: 200, startedAtSeconds: START }],
    },
    {
      owner: { kind: "worktree", id: TASK },
      members: [{ pid: 300, startedAtSeconds: START }],
    },
  ],
};

function samplesOf(minutes: Map<string, MinuteSamples>) {
  return [...minutes.values()].flatMap((groups) =>
    [...groups.values()].map(({ group, samples }) => ({ group, samples })),
  );
}

function partOf(
  samples: ReturnType<typeof samplesOf>,
  { subject, part }: { subject: string; part: string },
) {
  return samples.find(
    ({ group }) => group.subject === subject && group.part === part,
  )?.samples;
}

describe("LoadSamplerService", () => {
  let bed: LoadBed;
  const spent = new Map<number, number>();

  function busy(
    pid: number,
    { share, memoryMib }: { share: number; memoryMib: number },
  ): void {
    const cpuNs = (spent.get(pid) ?? 0) + share * SAMPLE_MS * NS_PER_MS;
    spent.set(pid, cpuNs);
    bed.usage.set({ pid, cpuNs, memoryBytes: memoryMib * MIB });
  }

  async function tickAfter(ms: number): Promise<void> {
    bed.clock.advance(ms);
    await bed.sampler.tick();
  }

  beforeEach(async () => {
    spent.clear();
    bed = await bootLoad();
    bed.clock.set(new Date("2026-05-04T09:00:00.000Z"));
    bed.snapshots.current = SNAPSHOT;
    bed.context.current = {
      tasks: [
        {
          taskId: TASK,
          repoId: REPO,
          worktreePath: "/work/a",
          branch: "ada/login",
          ports: { base: 4300, size: 10 },
        },
      ],
      sessionTask: new Map([["session-a", TASK]]),
      lanes: [],
      appRootPid: LOAD_APP_ROOT,
    };
    for (const pid of [LOAD_APP_ROOT, 101, 200, 300]) {
      busy(pid, { share: 0, memoryMib: 1 });
    }
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("measures each group's share of one core and its memory, and sums a task's parts into the task and its repo", async () => {
    await bed.sampler.tick();
    busy(LOAD_APP_ROOT, { share: 0.1, memoryMib: 100 });
    busy(101, { share: 0.2, memoryMib: 50 });
    busy(200, { share: 0.5, memoryMib: 300 });
    busy(300, { share: 1, memoryMib: 200 });

    await tickAfter(SAMPLE_MS);

    const samples = samplesOf(bed.sampler.drain());

    expect(samples).toHaveLength(5);
    expect(samples).toEqual(
      expect.arrayContaining([
        {
          group: { subject: "app", subjectId: "", part: "all" },
          samples: [{ cpu: 30, memoryBytes: 150 * MIB }],
        },
        {
          group: { subject: "task", subjectId: TASK, part: "session" },
          samples: [{ cpu: 50, memoryBytes: 300 * MIB }],
        },
        {
          group: { subject: "task", subjectId: TASK, part: "script" },
          samples: [{ cpu: 100, memoryBytes: 200 * MIB }],
        },
        {
          group: { subject: "task", subjectId: TASK, part: "all" },
          samples: [{ cpu: 150, memoryBytes: 500 * MIB }],
        },
        {
          group: { subject: "repo", subjectId: REPO, part: "all" },
          samples: [{ cpu: 150, memoryBytes: 500 * MIB }],
        },
      ]),
    );
  });

  it("reads only the processes it keeps", async () => {
    bed.snapshots.current = {
      ...SNAPSHOT,
      rows: [...SNAPSHOT.rows, row(900)],
    };

    await bed.sampler.tick();

    expect(bed.usage.reads.at(-1)?.toSorted()).toEqual([
      LOAD_APP_ROOT,
      101,
      200,
      300,
    ]);
  });

  it("keeps nothing from its first tick, which only sets where CPU time starts", async () => {
    await bed.sampler.tick();

    expect(bed.sampler.drain().size).toBe(0);
  });

  it("drops a tick that comes after more than three periods, as after the machine slept", async () => {
    await bed.sampler.tick();
    busy(200, { share: 0.5, memoryMib: 300 });

    await tickAfter(SAMPLE_MS * 3 + 1);
    expect(bed.sampler.drain().size).toBe(0);
    expect(
      bed.logger.entries.filter(({ message }) => message.includes("dropped")),
    ).toEqual([
      {
        level: "info",
        message: "a load sample was dropped, its tick came too late",
        fields: { wallMs: SAMPLE_MS * 3 + 1, sampleMs: SAMPLE_MS },
      },
    ]);

    busy(200, { share: 0.5, memoryMib: 300 });
    await tickAfter(SAMPLE_MS);
    expect(
      samplesOf(bed.sampler.drain()).find(
        ({ group: key }) => key.part === "session",
      )?.samples,
    ).toEqual([{ cpu: 50, memoryBytes: 300 * MIB }]);
  });

  it("skips a tick while the last one still runs", async () => {
    const release = bed.snapshots.hold();

    const first = bed.sampler.tick();
    await bed.sampler.tick();
    release();
    await first;

    expect(bed.snapshots.reads).toBe(1);
  });

  it("logs a tick that fails and keeps sampling at the next one", async () => {
    await bed.sampler.tick();
    bed.context.failWith(new Error("database is locked"));

    await tickAfter(SAMPLE_MS);
    bed.context.failWith(null);
    busy(LOAD_APP_ROOT, { share: 0.5, memoryMib: 1 });
    await tickAfter(SAMPLE_MS);

    expect(bed.logger.messages("warn")).toEqual([
      "the load could not be sampled",
    ]);
    expect(bed.sampler.drain().size).toBe(1);
  });

  it("waits for the tick under way when it stops, and ticks no more", async () => {
    const release = bed.snapshots.hold();
    const under = bed.sampler.tick();
    let stopped = false;

    const stopping = (async () => {
      await bed.sampler.stop();
      stopped = true;
    })();
    await Promise.resolve();
    const before = stopped;
    release();
    await Promise.all([under, stopping]);
    await bed.sampler.tick();

    expect(before).toBe(false);
    expect(bed.snapshots.reads).toBe(1);
  });

  it("files each sample under its minute, and keeps the minutes from the one given on when drained", async () => {
    await bed.sampler.tick();
    for (let tick = 0; tick < 6; tick += 1) {
      await tickAfter(SAMPLE_MS);
    }

    const drained = bed.sampler.drain("2026-05-04T09:01:00.000Z");
    const again = bed.sampler.drain();

    expect([...drained.keys()]).toEqual([
      "2026-05-04T09:00:00.000Z",
      "2026-05-04T09:01:00.000Z",
    ]);
    expect([...again.keys()]).toEqual(["2026-05-04T09:01:00.000Z"]);
    expect(bed.sampler.drain().size).toBe(0);
  });

  describe("containers", () => {
    const COMPOSE = {
      id: "c1",
      composeWorkingDir: "/work/a",
      composeConfigFiles: ["/work/a/compose.yaml"],
      bindSources: [],
      publicPorts: [],
    };
    let containerNs = 0;

    function containerBusy(share: number, memoryMib: number): void {
      containerNs += share * SAMPLE_MS * NS_PER_MS;
      bed.containers.measure({
        id: COMPOSE.id,
        cpuNs: containerNs,
        memoryBytes: memoryMib * MIB,
      });
    }

    beforeEach(() => {
      containerNs = 0;
      bed.containers.run(COMPOSE, { cpuNs: 0, memoryBytes: 0 });
    });

    it("measures a task's container in its container part, its whole and its repo", async () => {
      await bed.sampler.tick();
      containerBusy(0.4, 80);
      busy(300, { share: 1, memoryMib: 200 });

      await tickAfter(SAMPLE_MS);

      const samples = samplesOf(bed.sampler.drain());
      expect(partOf(samples, { subject: "task", part: "container" })).toEqual([
        { cpu: 40, memoryBytes: 80 * MIB },
      ]);
      expect(partOf(samples, { subject: "task", part: "all" })).toEqual([
        { cpu: 140, memoryBytes: 281 * MIB },
      ]);
      expect(partOf(samples, { subject: "repo", part: "all" })).toEqual([
        { cpu: 140, memoryBytes: 281 * MIB },
      ]);
    });

    it("gives no CPU to a container whose counter went backwards, as after a restart", async () => {
      await bed.sampler.tick();
      containerBusy(0.4, 80);
      await tickAfter(SAMPLE_MS);
      bed.sampler.drain();
      bed.containers.measure({ id: COMPOSE.id, cpuNs: 5, memoryBytes: MIB });

      await tickAfter(SAMPLE_MS);

      expect(
        partOf(samplesOf(bed.sampler.drain()), {
          subject: "task",
          part: "container",
        }),
      ).toEqual([{ cpu: 0, memoryBytes: MIB }]);
    });

    it("measures the tasks without containers while Docker is unreachable, tries again once per retry period and takes them back", async () => {
      bed.containers.reachable = false;
      await bed.sampler.tick();
      await tickAfter(SAMPLE_MS);
      await tickAfter(SAMPLE_MS);
      expect(bed.containers.lists).toBe(1);
      expect(
        partOf(samplesOf(bed.sampler.drain()), {
          subject: "task",
          part: "container",
        }),
      ).toBeUndefined();

      bed.containers.reachable = true;
      await tickAfter(30_000 - 2 * SAMPLE_MS);
      expect(bed.containers.lists).toBe(2);
      containerBusy(0.2, 10);
      await tickAfter(SAMPLE_MS);

      expect(
        partOf(samplesOf(bed.sampler.drain()), {
          subject: "task",
          part: "container",
        }),
      ).toEqual([
        { cpu: 0, memoryBytes: 0 },
        { cpu: 20, memoryBytes: 10 * MIB },
      ]);
      expect(
        (
          await bed.db
            .selectFrom("load_annotation")
            .select("value")
            .where("kind", "=", "docker")
            .execute()
        ).map(({ value }) => value),
      ).toEqual(["unreachable", "reachable"]);
    });

    it("leaves a Linux process of a running container to the container measure", async () => {
      bed.snapshots.current = {
        ...SNAPSHOT,
        rows: [...SNAPSHOT.rows, row(900), row(901)],
      };
      bed.usage.setCwd(900, "/work/a/api");
      bed.usage.setContainer(900, COMPOSE.id);
      bed.usage.setCwd(901, "/work/a/web");
      busy(900, { share: 0, memoryMib: 1 });
      busy(901, { share: 0, memoryMib: 1 });
      await bed.sampler.tick();
      busy(900, { share: 1, memoryMib: 200 });
      busy(901, { share: 0.5, memoryMib: 30 });
      containerBusy(0.1, 10);

      await tickAfter(SAMPLE_MS);

      expect(
        partOf(samplesOf(bed.sampler.drain()), {
          subject: "task",
          part: "other",
        }),
      ).toEqual([{ cpu: 50, memoryBytes: 30 * MIB }]);
    });
  });

  it("samples by itself every ten seconds, until the app quits", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      bed.sampler.onApplicationBootstrap();
      const reads = bed.snapshots.reads;

      await vi.advanceTimersByTimeAsync(SAMPLE_MS);
      await bed.sampler.settled();
      expect(bed.snapshots.reads).toBe(reads + 1);

      await bed.sampler.onApplicationShutdown();
      await vi.advanceTimersByTimeAsync(SAMPLE_MS);
      expect(bed.snapshots.reads).toBe(reads + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});
