import type { TestingModule } from "@nestjs/testing";
import type { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import type { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import type { FakeWatchdogAdapter } from "@repo/core/modules/process/adapters/watchdog/fake-watchdog.adapter";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import {
  afterTheScan,
  holdTableReads,
} from "@repo/core/test-utils/hold-table-reads";
import {
  bootProcessService,
  PROCESS_TEST_CWD as CWD,
} from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const INPUT = {
  owner: { kind: "worktree" as const, id: "task-1" },
  command: "agent",
  args: [],
  cwd: CWD,
};

describe("ProcessScanService, through the processes it keeps on record", () => {
  let module: TestingModule;
  let port: FakeProcessAdapter;
  let registry: InMemoryProcessRegistryAdapter;
  let service: ProcessService;
  let watchdog: FakeWatchdogAdapter;

  async function boot(): Promise<void> {
    ({ module, port, registry, service, watchdog } = await bootProcessService({
      saved: null,
      prepare: () => {},
      shellReads: null,
    }));
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await service.stopAll();
    await module.close();
  });

  describe("a root gone before the table could date it", () => {
    const CHILD = 7200;
    const WALL_CLOCK_MS = 1_800_000_000_500;
    const WALL_CLOCK_SECONDS = Math.floor(WALL_CLOCK_MS / 1000);

    it("reaps the child it left, which a table trailing the wall clock dates a second earlier", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: WALL_CLOCK_MS });
      await boot();
      const spawn = port.spawn.bind(port);
      vi.spyOn(port, "spawn").mockImplementationOnce(async (input) => {
        const spawned = await spawn(input);
        port.rows.splice(
          port.rows.findIndex((row) => row.pid === spawned.pid),
          1,
        );
        port.addRow({
          pid: CHILD,
          ppid: 1,
          pgid: spawned.pid,
          startedAtSeconds: WALL_CLOCK_SECONDS - 1,
        });
        return spawned;
      });

      const { pid, exited } = await service.start(INPUT);
      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;
      vi.useRealTimers();

      expect(port.signals).toContainEqual({
        target: { pgid: pid },
        signal: "SIGTERM",
      });
      expect(port.rows.some((row) => row.pid === CHILD)).toBe(false);
    });
  });

  describe("the scan's own pace", () => {
    it("starts no scan while one still reads the table, then goes on", async () => {
      await boot();
      await service.start(INPUT);
      const table = holdTableReads(port);
      table.hold = 1;
      await table.whenHeld(1);
      const { reads } = table;

      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });

      expect(table.reads).toBe(reads);
      table.release();
      await table.whenAnotherRead();
    });

    it("writes the record only when a tree changed, even when one member replaced another", async () => {
      await boot();
      const { pid } = await service.start(INPUT);
      port.addRow({ pid: 7101, ppid: pid, pgid: pid });
      port.addRow({ pid: 7102, ppid: pid, pgid: pid });
      const table = holdTableReads(port);
      await table.whenAnotherRead();
      await table.whenAnotherRead();
      const write = vi.spyOn(registry, "write");

      await table.whenAnotherRead();
      vi.mocked(port.readTable).mockRejectedValueOnce(new Error("no table"));
      await table.whenAnotherRead();
      expect(write).not.toHaveBeenCalled();

      port.remove(7102);
      port.addRow({ pid: 7103, ppid: pid, pgid: pid });
      await table.whenAnotherRead();
      await table.whenAnotherRead();

      expect(
        registry.state?.processes[0]?.tree.members.map((member) => member.pid),
      ).toEqual([7101, 7103]);
    });

    it("reads nothing once nothing is on record, nor once the host stopped", async () => {
      await boot();
      const { id } = await service.start(INPUT);
      await service.reap(id);
      const table = holdTableReads(port);

      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });

      expect(table.reads).toBe(0);

      const { pid } = await service.start(INPUT);
      port.unkillable.add(pid);
      const stopping = service.stopAll();
      port.unkillable.clear();
      await stopping;
      const { reads } = table;
      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });

      expect(table.reads).toBe(reads);
    });
  });

  describe("what a kept process leaves behind", () => {
    const ESCAPEE = 7300;

    it("puts what stayed in the group of a root on record as soon as its exit is heard", async () => {
      await boot();
      const { pid, exited } = await service.start({
        ...INPUT,
        afterExit: "keep",
      });
      port.addRow({ pid: ESCAPEE, ppid: 1, pgid: pid });

      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;

      const members = [{ pid: ESCAPEE, startedAtSeconds: port.now }];
      expect(registry.state?.processes[0]?.tree.members).toEqual(members);
      expect(watchdog.lastTrees?.[0]?.members).toEqual(members);
    });

    it("still stops what stayed in the group of a root when a scan fails while its exit is handled", async () => {
      await boot();
      const { pid, exited } = await service.start(INPUT);
      port.addRow({ pid: ESCAPEE, ppid: 1, pgid: pid });
      const adoption = Promise.withResolvers<never>();
      const read = port.readTable.bind(port);
      const reading = vi
        .spyOn(port, "readTable")
        .mockReturnValueOnce(adoption.promise)
        .mockRejectedValue(new Error("no table"));

      port.exit(pid, { code: 0, signal: null, error: null });
      await vi.waitFor(() => {
        expect(reading.mock.calls.length).toBeGreaterThan(2);
      });
      reading.mockImplementation(read);
      adoption.reject(new Error("no table"));
      await exited;

      expect(port.rows.some((row) => row.pid === ESCAPEE)).toBe(false);
    });

    it("keeps an escapee no scan saw on record, by its marker, until its owner is stopped", async () => {
      await boot();
      const { id, pid, exited } = await service.start({
        ...INPUT,
        afterExit: "keep",
      });
      port.addRow({ pid: ESCAPEE, ppid: 1, pgid: ESCAPEE });
      port.details.set(ESCAPEE, { command: "server", cwd: CWD, marker: id });

      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;
      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });

      expect(port.signals).toEqual([]);
      expect(registry.state?.processes[0]?.tree.members).toEqual([
        { pid: ESCAPEE, startedAtSeconds: port.now },
      ]);
      await expect(service.reapOwner(INPUT.owner)).resolves.toEqual(["killed"]);
      expect(port.rows.some((row) => row.pid === ESCAPEE)).toBe(false);
    });

    it.each([
      { title: "a kept root that exited", isRootGone: true },
      { title: "a member of a root that still runs", isRootGone: false },
    ])(
      "spares a program that took the group of $title while the table could not be read",
      async ({ isRootGone }) => {
        await boot();
        const { pid, exited } = await service.start({
          ...INPUT,
          afterExit: "keep",
        });
        const group = isRootGone ? pid : 7301;
        port.addRow({ pid: 7301, ppid: pid, pgid: group });
        const table = holdTableReads(port);
        await table.whenAnotherRead();
        await table.whenAnotherRead();
        if (isRootGone) {
          port.exit(pid, { code: 0, signal: null, error: null });
          await exited;
        }

        const failed = vi.spyOn(port, "readTable");
        failed.mockClear();
        failed.mockRejectedValue(new Error("no table"));
        port.remove(7301);
        await vi.waitFor(() => {
          expect(failed.mock.calls.length).toBeGreaterThan(1);
        });
        port.addRow({
          pid: ESCAPEE,
          ppid: 1,
          pgid: group,
          startedAtSeconds: port.now + 1,
        });
        failed.mockImplementation(() => Promise.resolve([...port.rows]));
        await service.reapOwner(INPUT.owner);

        expect(port.rows.some((row) => row.pid === ESCAPEE)).toBe(true);
      },
    );

    it("keeps what a member leaves in its group as it exits between two scans, until its owner is stopped", async () => {
      await boot();
      const { pid, exited } = await service.start({
        ...INPUT,
        afterExit: "keep",
      });
      port.addRow({ pid: 7301, ppid: pid, pgid: pid });
      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;

      port.remove(7301);
      port.addRow({ pid: ESCAPEE, ppid: 1, pgid: pid });
      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });

      expect(port.signals).toEqual([]);
      await expect(service.reapOwner(INPUT.owner)).resolves.toEqual(["killed"]);
      expect(port.rows.some((row) => row.pid === ESCAPEE)).toBe(false);
    });
  });

  it("reaps what a member left in its group, though a scan fails while the reap reads the table", async () => {
    const MEMBER = 7301;
    const LEFT = 7302;
    await boot();
    const { pid } = await service.start(INPUT);
    port.addRow({ pid: MEMBER, ppid: pid, pgid: MEMBER });
    const table = holdTableReads(port);
    await table.whenAnotherRead();
    await table.whenAnotherRead();
    const scan = Promise.withResolvers<never>();
    const reads = table.reads;
    vi.mocked(port.readTable).mockReturnValueOnce(scan.promise);
    await vi.waitFor(
      () => {
        expect(vi.mocked(port.readTable).mock.calls.length).toBeGreaterThan(
          reads,
        );
      },
      { interval: 1 },
    );
    port.remove(MEMBER);
    port.addRow({ pid: LEFT, ppid: 1, pgid: MEMBER });
    table.hold = 1;

    const reaped = service.reapOwner(INPUT.owner);
    await table.whenHeld(1);
    scan.reject(new Error("no table"));
    await afterTheScan();
    table.release();

    await expect(reaped).resolves.toEqual(["killed"]);
    expect(port.rows.some((row) => row.pid === LEFT)).toBe(false);
  });

  describe("a table read that overlaps an exit", () => {
    const CHILD = 7100;
    const EXIT = { code: 0, signal: null, error: null };

    function isChildRunning(): boolean {
      return port.rows.some((row) => row.pid === CHILD);
    }

    it("does not forget a process to a read older than it", async () => {
      await boot();
      await service.start({
        ...INPUT,
        owner: { kind: "session", id: "other" },
        afterExit: "keep",
      });
      const table = holdTableReads(port);
      table.hold = 1;
      await table.whenHeld(1);

      const { pid, exited } = await service.start(INPUT);
      port.addRow({ pid: CHILD, ppid: 1, pgid: pid });
      table.hold = 1;
      port.exit(pid, EXIT);
      await table.whenHeld(2);
      table.release();
      await afterTheScan();
      table.release();
      await exited;

      expect(port.signals).toContainEqual({
        target: { pgid: pid },
        signal: "SIGTERM",
      });
      expect(isChildRunning()).toBe(false);
    });

    it("does not forget what a kept process left to a read older than it", async () => {
      await boot();
      await service.start({
        ...INPUT,
        owner: { kind: "session", id: "other" },
      });
      const table = holdTableReads(port);
      table.hold = 1;
      await table.whenHeld(1);

      const { pid, exited } = await service.start({
        ...INPUT,
        afterExit: "keep",
      });
      port.addRow({ pid: CHILD, ppid: 1, pgid: pid });
      port.exit(pid, EXIT);
      await exited;
      table.release();
      await afterTheScan();

      await expect(service.reapOwner(INPUT.owner)).resolves.toEqual(["killed"]);
      expect(isChildRunning()).toBe(false);
    });

    it("does not forget a process to a fresh read while its exit is handled", async () => {
      await boot();
      const { pid, exited } = await service.start(INPUT);
      port.addRow({ pid: CHILD, ppid: 1, pgid: pid });
      const table = holdTableReads(port);
      table.hold = 1;

      port.exit(pid, EXIT);
      await table.whenHeld(1);
      await table.whenAnotherRead();
      table.release();
      await exited;

      expect(isChildRunning()).toBe(false);
    });

    it("does not drop an adopted child on a read older than the adoption", async () => {
      await boot();
      const { id, pid, exited } = await service.start({
        ...INPUT,
        afterExit: "keep",
      });
      const table = holdTableReads(port);
      table.hold = 1;
      await table.whenHeld(1);

      port.addRow({ pid: CHILD, ppid: 1, pgid: pid });
      port.exit(pid, EXIT);
      await exited;
      table.release();
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });

      expect(registry.state?.processes[0]?.tree.members).toEqual([
        { pid: CHILD, startedAtSeconds: port.now },
      ]);
      await expect(service.reap(id)).resolves.toBe("killed");
      expect(isChildRunning()).toBe(false);
    });

    it("adopts a child older than the second it read for a root already gone", async () => {
      await boot();
      const spawn = port.spawn.bind(port);
      vi.spyOn(port, "spawn").mockImplementation(async (input) => {
        const startedAtSeconds = Math.floor(Date.now() / 1000);
        const spawned = await spawn(input);
        port.addRow({
          pid: CHILD,
          ppid: 1,
          pgid: spawned.pid,
          startedAtSeconds,
        });
        port.exit(spawned.pid, EXIT);
        vi.spyOn(Date, "now").mockReturnValue((startedAtSeconds + 1) * 1000);
        return spawned;
      });

      const { exited } = await service.start(INPUT);
      await exited;
      vi.mocked(Date.now).mockRestore();

      expect(isChildRunning()).toBe(false);
    });

    it("forgets a kept process whose adoption read failed, once nothing is left", async () => {
      await boot();
      const { pid, exited } = await service.start({
        ...INPUT,
        afterExit: "keep",
      });
      vi.spyOn(port, "readTable").mockRejectedValueOnce(
        new Error("table gone"),
      );

      port.exit(pid, EXIT);
      await exited;

      await vi.waitFor(() => {
        expect(registry.state?.processes).toEqual([]);
      });
    });
  });
});
