import type { TestingModule } from "@nestjs/testing";
import type { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import { type FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  bootProcessService,
  leftover,
  PROCESS_TEST_CWD as CWD,
  registryState as state,
} from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const INTENT = {
  id: "intent-1",
  owner: { kind: "session" as const, id: "old" },
  cwd: CWD,
};

const INPUT = {
  owner: { kind: "session" as const, id: "session-1" },
  command: "agent",
  args: [],
  cwd: CWD,
};

describe("ProcessCleanupService, run by ProcessService as it starts up", () => {
  let module: TestingModule;
  let logger: FakeLoggerAdapter;
  let port: FakeProcessAdapter;
  let registry: InMemoryProcessRegistryAdapter;
  let service: ProcessService;

  async function boot(
    saved: InMemoryProcessRegistryAdapter["state"] = null,
    prepare: (fake: FakeProcessAdapter) => void = () => {},
  ): Promise<void> {
    ({ module, logger, port, registry, service } = await bootProcessService({
      saved,
      prepare,
      shellReads: null,
    }));
  }

  function messages(): string[] {
    return logger.entries.map((entry) => entry.message);
  }

  afterEach(async () => {
    await service.stopAll();
    await module.close();
  });

  it("stops a recorded process and its members, then forgets them", async () => {
    await boot(state([leftover(600, [601])]), (fake) => {
      fake.addRow({ pid: 600, startedAtSeconds: 1500 });
      fake.addRow({ pid: 601, ppid: 1, pgid: 601, startedAtSeconds: 1500 });
    });

    expect(port.rows.map((row) => row.pid)).not.toContain(600);
    expect(port.rows.map((row) => row.pid)).not.toContain(601);
    expect(registry.state?.processes).toEqual([]);
  });

  it("stops the tree of a process carrying the marker of an intent, then forgets the intent", async () => {
    await boot({ ...state([]), intents: [INTENT] }, (fake) => {
      fake.addRow({ pid: 801, ppid: 800, pgid: 800, startedAtSeconds: 1600 });
      fake.addRow({ pid: 800, ppid: 1, pgid: 800, startedAtSeconds: 1600 });
      fake.addRow({ pid: 802, ppid: 801, pgid: 802, startedAtSeconds: 1700 });
      for (const pid of [800, 801]) {
        fake.details.set(pid, {
          command: "claude",
          cwd: CWD,
          marker: "intent-1",
        });
      }
    });

    expect(port.rows.map((row) => row.pid)).not.toContain(800);
    expect(port.rows.map((row) => row.pid)).not.toContain(801);
    expect(port.rows.map((row) => row.pid)).not.toContain(802);
    expect(registry.state?.intents).toEqual([]);
    expect(registry.state?.processes).toEqual([]);
  });

  it.each([
    {
      title: "the parent, not the child listed before it",
      rows: [
        { pid: 801, ppid: 800, startedAtSeconds: 1600 },
        { pid: 800, ppid: 1, startedAtSeconds: 1600 },
      ],
      root: 800,
    },
    {
      title: "the earliest of two started apart",
      rows: [
        { pid: 810, ppid: 1, startedAtSeconds: 1700 },
        { pid: 805, ppid: 1, startedAtSeconds: 1600 },
        { pid: 811, ppid: 1, startedAtSeconds: 1800 },
      ],
      root: 805,
    },
  ])(
    "keeps on record as the process of an intent $title",
    async ({ rows, root }) => {
      await boot({ ...state([]), intents: [INTENT] }, (fake) => {
        for (const row of rows) {
          fake.addRow(row);
          fake.details.set(row.pid, {
            command: "claude",
            cwd: CWD,
            marker: INTENT.id,
          });
          fake.unkillable.add(row.pid);
        }
      });

      expect(
        registry.state?.processes.map(({ tree }) => tree.root.pid),
      ).toEqual([root]);
      port.unkillable.clear();
    },
  );

  it("stops nothing for an intent whose marker no process carries", async () => {
    await boot({ ...state([]), intents: [INTENT] }, (fake) => {
      fake.addRow({ pid: 900, startedAtSeconds: 1600 });
      fake.details.set(900, { command: "x", cwd: CWD, marker: "another" });
      fake.addRow({ pid: 901, startedAtSeconds: 1600 });
      fake.details.set(901, { command: "x", cwd: "/", marker: "intent-1" });
    });

    expect(port.signals).toEqual([]);
    expect(port.rows.map((row) => row.pid)).toEqual(
      expect.arrayContaining([900, 901]),
    );
    expect(registry.state?.intents).toEqual([]);
  });

  it("leaves a pid reused by another program alone", async () => {
    await boot(state([leftover(600)]), (fake) => {
      fake.addRow({ pid: 600, startedAtSeconds: 1800 });
    });

    expect(port.signals).toEqual([]);
    expect(port.rows.map((row) => row.pid)).toContain(600);
  });

  it("stops an escapee carrying the exact marker", async () => {
    await boot(state([leftover(600)]), (fake) => {
      fake.addRow({ pid: 700, startedAtSeconds: 1600 });
      fake.details.set(700, {
        command: "server",
        cwd: "/elsewhere",
        marker: "old-600",
      });
    });

    expect(port.rows.map((row) => row.pid)).not.toContain(700);
  });

  it.each([
    {
      title: "another marker",
      marker: "old-999",
      cwd: "/elsewhere",
      startedAtSeconds: 1600,
    },
    {
      title: "a launched app in /",
      marker: "old-600",
      cwd: "/",
      startedAtSeconds: 1600,
    },
    {
      title: "a process older than the session",
      marker: "old-600",
      cwd: "/elsewhere",
      startedAtSeconds: 1400,
    },
  ])("does not stop $title", async ({ marker, cwd, startedAtSeconds }) => {
    await boot(state([leftover(600)]), (fake) => {
      fake.addRow({ pid: 700, startedAtSeconds });
      fake.details.set(700, { command: "app", cwd, marker });
    });

    expect(port.rows.map((row) => row.pid)).toContain(700);
  });

  it("flags an orphan in the worktree without killing it", async () => {
    await boot(state([leftover(600)]), (fake) => {
      fake.addRow({ pid: 700, startedAtSeconds: 1600 });
      fake.details.set(700, {
        command: "server --port 1",
        cwd: `${CWD}/sub`,
        marker: null,
      });
    });

    expect(port.rows.map((row) => row.pid)).toContain(700);
    expect(port.signals).toEqual([]);
    const entry = logger.entries.find(
      (log) => log.message === "orphan process suspected",
    );
    expect(entry?.level).toBe("warn");
    expect(entry?.fields).toMatchObject({
      pid: 700,
      ppid: 1,
      command: "server --port 1",
      cwd: `${CWD}/sub`,
    });
    expect(registry.state?.suspects.map((suspect) => suspect.pid)).toEqual([
      700,
    ]);
  });

  it.each([
    {
      title: "a sibling directory sharing the prefix",
      cwd: `${CWD}-other`,
      startedAtSeconds: 1600,
    },
    {
      title: "a process older than the session",
      cwd: CWD,
      startedAtSeconds: 1400,
    },
  ])("does not flag $title", async ({ cwd, startedAtSeconds }) => {
    await boot(state([leftover(600)]), (fake) => {
      fake.addRow({ pid: 700, startedAtSeconds });
      fake.details.set(700, { command: "x", cwd, marker: null });
    });

    expect(registry.state?.suspects).toEqual([]);
  });

  it("flags an orphan started in the same second as the leftover", async () => {
    await boot(state([leftover(600)]), (fake) => {
      fake.addRow({ pid: 700, startedAtSeconds: 1500 });
      fake.details.set(700, { command: "server", cwd: CWD, marker: null });
    });

    expect(registry.state?.suspects.map(({ pid }) => pid)).toEqual([700]);
  });

  it("does not flag the program that started Verdikt, though it runs in the worktree", async () => {
    await boot(state([leftover(600)]), (fake) => {
      fake.rows.splice(0, 1);
      fake.addRow({ pid: fake.selfPid(), ppid: 700, startedAtSeconds: 1 });
      fake.addRow({ pid: 700, startedAtSeconds: 1600 });
      fake.details.set(700, { command: "zsh", cwd: CWD, marker: null });
    });

    expect(registry.state?.suspects).toEqual([]);
  });

  it("says once that a known suspect still runs, and forgets a gone one", async () => {
    const suspect = {
      pid: 700,
      startedAtSeconds: 1600,
      command: "server",
      cwd: CWD,
    };
    const gone = { ...suspect, pid: 701 };
    await boot(
      {
        bootTimeSeconds: 1000,
        processes: [],
        intents: [],
        suspects: [suspect, gone],
      },
      (fake) => {
        fake.addRow({ pid: 700, startedAtSeconds: 1600 });
      },
    );

    expect(
      messages().filter(
        (message) => message === "orphan process still running",
      ),
    ).toHaveLength(1);
    expect(registry.state?.suspects).toEqual([suspect]);
    expect(port.signals).toEqual([]);
  });

  it("stops an escapee older than another leftover, by its marker", async () => {
    const older = leftover(600);
    const newer = leftover(700);
    newer.tree.root.startedAtSeconds = 1700;
    await boot(state([older, newer]), (fake) => {
      fake.addRow({ pid: 650, startedAtSeconds: 1600 });
      fake.details.set(650, { command: "x", cwd: CWD, marker: older.id });
    });

    expect(port.rows.map((row) => row.pid)).not.toContain(650);
  });

  it("says which leftover it stopped, and nothing of one already gone", async () => {
    await boot(state([leftover(600), leftover(601)]), (fake) => {
      fake.addRow({ pid: 600, startedAtSeconds: 1500 });
    });

    expect(
      logger.entries
        .filter(
          (entry) =>
            entry.message === "process cleanup stopped a leftover process",
        )
        .map((entry) => entry.fields),
    ).toMatchObject([{ id: "old-600", pid: 600 }]);
  });

  it("does not suspect a leftover it keeps on record", async () => {
    await boot(state([leftover(600)]), (fake) => {
      fake.addRow({ pid: 600, startedAtSeconds: 1500 });
      fake.details.set(600, { command: "x", cwd: CWD, marker: null });
      fake.unkillable.add(600);
    });

    expect(registry.state?.processes.map((entry) => entry.id)).toEqual([
      "old-600",
    ]);
    expect(registry.state?.suspects).toEqual([]);
    port.unkillable.clear();
  });

  it("starts processes all the same when the cleanup fails, and says so", async () => {
    await boot();
    registry.state = state([leftover(600)]);
    vi.spyOn(port, "bootTimeSeconds").mockImplementationOnce(() => {
      throw new Error("no boot time");
    });
    service.onApplicationBootstrap();

    await expect(service.start(INPUT)).resolves.toMatchObject({
      pid: expect.any(Number),
    });
    expect(messages()).toContain("process start-up cleanup failed");
  });

  it("keeps an unconfirmed process for the next start", async () => {
    const entry = leftover(600);
    await boot(state([entry]), (fake) => {
      fake.addRow({ pid: 600, startedAtSeconds: 1500 });
      fake.unkillable.add(600);
    });

    expect(registry.state?.processes.map((kept) => kept.id)).toEqual([
      entry.id,
    ]);
    expect(messages()).toContain(
      "process cleanup could not confirm a process gone",
    );
    port.unkillable.clear();
  });

  it("keeps everything when the table cannot be read", async () => {
    const entry = leftover(600);
    await boot(state([entry]), (fake) => {
      fake.tableFailure = "no table";
    });

    expect(registry.state?.processes).toEqual([entry]);
    port.tableFailure = null;
  });

  it("keeps an intent when the table cannot be read, so the next start still stops its process", async () => {
    await boot({ ...state([]), intents: [INTENT] }, (fake) => {
      fake.tableFailure = "no table";
    });

    expect(registry.state?.intents).toEqual([INTENT]);
    port.tableFailure = null;
  });

  it("discards the registry after a reboot", async () => {
    await boot(
      {
        bootTimeSeconds: 100,
        processes: [leftover(600)],
        intents: [],
        suspects: [],
      },
      (fake) => {
        fake.addRow({ pid: 600, startedAtSeconds: 1500 });
      },
    );

    expect(port.signals).toEqual([]);
    expect(port.rows.map((row) => row.pid)).toContain(600);
    expect(registry.state?.processes).toEqual([]);
  });

  it("warns when the registry is unreadable, and carries on", async () => {
    port = new FakeProcessAdapter();
    await boot(null, () => {});
    registry.problem = "bad json";
    service.onApplicationBootstrap();
    await service.whenReady();

    expect(messages()).toContain("process registry could not be read");
  });

  it("waits for the cleanup before starting anything", async () => {
    await boot(state([leftover(600)]), (fake) => {
      fake.addRow({ pid: 600, startedAtSeconds: 1500 });
    });
    registry.state = state([leftover(601)]);
    port.addRow({ pid: 601, startedAtSeconds: 1500 });
    port.stubborn.add(601);
    service.onApplicationBootstrap();

    const { pid } = await service.start(INPUT);

    expect(port.rows.map((row) => row.pid)).not.toContain(601);
    expect(port.rows.map((row) => row.pid)).toContain(pid);
  });
});
