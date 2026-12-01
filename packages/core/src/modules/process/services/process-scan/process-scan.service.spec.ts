import type { TestingModule } from "@nestjs/testing";
import type { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import type { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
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

  async function boot(): Promise<void> {
    ({ module, port, registry, service } = await bootProcessService({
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
