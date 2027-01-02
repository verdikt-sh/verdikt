import type { TestingModule } from "@nestjs/testing";
import type { ProcessRow } from "@repo/core/libs/process/process-tree";
import { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import {
  PROCESS_REGISTRY_PORT,
  type ProcessOwner,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { ProcfsProcessTableClient } from "@repo/core/modules/process/adapters/process/procfs-process-table.client";
import { SysctlProcessTableClient } from "@repo/core/modules/process/adapters/process/sysctl-process-table.client";
import { FakeWatchdogAdapter } from "@repo/core/modules/process/adapters/watchdog/fake-watchdog.adapter";
import { WATCHDOG_PORT } from "@repo/core/modules/process/adapters/watchdog/watchdog.port";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ProcessReaperService } from "@repo/core/modules/process/services/process-reaper/process-reaper.service";
import type { ShellReadResult } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  InMemoryDatabaseDialectAdapter,
  type FakeLoggerAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { holdTableReads } from "@repo/core/test-utils/hold-table-reads";
import {
  bootProcessService,
  leftover,
  PROCESS_TEST_CWD as CWD,
  registryState as state,
} from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const INPUT = {
  owner: { kind: "worktree" as const, id: "task-1" },
  command: "agent",
  args: [],
  cwd: CWD,
};

const SESSION = { kind: "session" as const, id: "session-1" };

const FIRST_SPAWNED_PID = 5000;

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe("ProcessService", () => {
  let module: TestingModule;
  let logger: FakeLoggerAdapter;
  let port: FakeProcessAdapter;
  let registry: InMemoryProcessRegistryAdapter;
  let watchdog: FakeWatchdogAdapter;
  let service: ProcessService;
  let shellReads: Promise<ShellReadResult>[] | null = null;

  async function boot(
    saved: InMemoryProcessRegistryAdapter["state"] = null,
    prepare: (fake: FakeProcessAdapter) => void = () => {},
  ): Promise<void> {
    ({ module, logger, port, registry, watchdog, service } =
      await bootProcessService({ saved, prepare, shellReads }));
  }

  async function startInPty(
    owner: ProcessOwner = INPUT.owner,
  ): Promise<{ id: string; pid: number }> {
    await boot();
    const { id, pid } = await service.startThrough(
      { ...INPUT, owner, runsInPty: true },
      (env) => port.spawn({ ...INPUT, env }),
    );
    port.signals.length = 0;
    return { id, pid };
  }

  function signals(): string[] {
    return port.signals.map((sent) => sent.signal);
  }

  function messages(): string[] {
    return logger.entries.map((entry) => entry.message);
  }

  function failReadsUntilLooksFailed(times: number): void {
    const read = port.readTable.bind(port);
    vi.spyOn(port, "readTable").mockImplementation(() => {
      const failed = messages().filter(
        (message) => message === "process escapees could not be looked for",
      ).length;
      return failed < times ? Promise.reject(new Error("no table")) : read();
    });
  }

  function bootReadingShell(reads: Promise<ShellReadResult>[]): Promise<void> {
    shellReads = reads;
    return boot();
  }

  afterEach(async () => {
    shellReads = null;
    await service.stopAll();
    await module.close();
  });

  describe("the environment of a started process", () => {
    it("is not started before the shell has answered", async () => {
      const answer = Promise.withResolvers<ShellReadResult>();
      await bootReadingShell([answer.promise]);

      const starting = service.start(INPUT);
      await new Promise((resolve) => setImmediate(resolve));

      expect(port.spawned).toEqual([]);

      answer.resolve({
        ok: true,
        env: { PATH: "/shell/bin", CLAUDE_CODE_OAUTH_TOKEN: "token" },
      });
      const started = await starting;

      expect(port.spawned[0]?.env).toMatchObject({
        CLAUDE_CODE_OAUTH_TOKEN: "token",
        VERDIKT_PROCESS_ID: started.id,
      });
      expect(port.spawned[0]?.env.PATH?.split(":")[0]).toBe("/shell/bin");
    });

    it("lets the caller's variables win over the shell's", async () => {
      await bootReadingShell([
        Promise.resolve({
          ok: true,
          env: { PATH: "/shell/bin", MINE: "shell" },
        }),
      ]);

      await service.start({ ...INPUT, env: { MINE: "caller" } });

      expect(port.spawned[0]?.env.MINE).toBe("caller");
    });

    it("starts nothing when the app stops during the wait", async () => {
      await bootReadingShell([
        Promise.withResolvers<ShellReadResult>().promise,
      ]);

      const starting = service.start(INPUT);
      await service.stopAll();

      await expect(starting).rejects.toThrow("the process module is stopping");
      expect(port.spawned).toEqual([]);
    });

    it("starts nothing when the caller stopped waiting during the wait", async () => {
      const answer = Promise.withResolvers<ShellReadResult>();
      await bootReadingShell([answer.promise]);
      const caller = new AbortController();

      const reading = service.readOutput({
        owner: { kind: "claude-code", id: "version" },
        command: "/usr/bin/claude",
        args: ["--version"],
        cwd: "/",
        timeoutMs: 1000,
        signal: caller.signal,
      });
      caller.abort();
      answer.resolve({ ok: true, env: { PATH: "/shell/bin" } });

      await expect(reading).rejects.toThrow("the caller stopped waiting");
      expect(port.spawned).toEqual([]);
    });

    it("lets the caller look a last time once all it waits for is there, and start nothing", async () => {
      const answer = Promise.withResolvers<ShellReadResult>();
      await bootReadingShell([answer.promise]);
      const looked = vi.fn(() => Promise.reject(new Error("it changed")));

      const starting = service.start({ ...INPUT, beforeSpawn: looked });
      await new Promise((resolve) => setImmediate(resolve));
      expect(looked).not.toHaveBeenCalled();
      answer.resolve({ ok: true, env: { PATH: "/shell/bin" } });

      await expect(starting).rejects.toThrow("it changed");
      expect(port.spawned).toEqual([]);
    });

    it("starts nothing when the app stops while the caller looks a last time", async () => {
      await boot();
      const look = Promise.withResolvers<void>();
      const looked = vi.fn(() => look.promise);

      const starting = service.start({ ...INPUT, beforeSpawn: looked });
      await vi.waitFor(() => {
        expect(looked).toHaveBeenCalledOnce();
      });
      const stopping = service.stopAll();
      look.resolve();

      await expect(starting).rejects.toThrow("the process module is stopping");
      await stopping;
      expect(port.spawned).toEqual([]);
    });

    it("still starts when the shell could not be read", async () => {
      const failed = Promise.resolve<ShellReadResult>({
        ok: false,
        reason: "timed-out",
        detail: "no answer",
        stderr: "",
      });
      await bootReadingShell([failed, failed]);

      await service.start(INPUT);

      expect(port.spawned[0]?.env.PATH).toContain("/opt/homebrew/bin");
    });
  });

  describe("start", () => {
    it("marks the process, tells the watchdog and records it", async () => {
      await boot();

      const started = await service.start(INPUT);

      expect(port.spawned[0]?.env.VERDIKT_PROCESS_ID).toBe(started.id);
      expect(watchdog.starts).toBe(1);
      expect(watchdog.lastTrees?.map((tree) => tree.root.pid)).toEqual([
        started.pid,
      ]);
      expect(registry.state?.processes.map((entry) => entry.id)).toEqual([
        started.id,
      ]);
    });

    it("starts only one watchdog for several processes", async () => {
      await boot();

      await service.start(INPUT);
      await service.start(INPUT);

      expect(watchdog.starts).toBe(1);
    });

    it("starts no watchdog while nothing runs", async () => {
      await boot();

      expect(watchdog.starts).toBe(0);
    });

    it("records descendants found by the scan, and tells the watchdog", async () => {
      await boot();
      const { pid } = await service.start(INPUT);

      port.addRow({ pid: 7000, ppid: pid, pgid: 7000 });

      await vi.waitFor(() => {
        expect(registry.state?.processes[0]?.tree.members).toEqual([
          { pid: 7000, startedAtSeconds: port.now },
        ]);
        expect(watchdog.lastTrees?.[0]?.members).toHaveLength(1);
      });
    });

    it("follows what a process writes when asked, in the agent environment, under its owner, and keeps what it leaves once it exits", async () => {
      await boot();
      const pieces: string[] = [];

      const started = await service.start({
        ...INPUT,
        owner: { kind: "worktree", id: "task-1" },
        env: { VERDIKT_PORT: "4300" },
        afterExit: "keep",
        onOutput: (piece) =>
          pieces.push(`${piece.stream}:${decode(piece.bytes)}`),
      });
      port.write(started.pid, { stream: "out", text: "ready\n" });
      port.write(started.pid, { stream: "err", text: "warn\n" });
      port.addRow({ pid: 7100, ppid: 1, pgid: started.pid });
      port.exit(started.pid, { code: 0, signal: null, error: null });
      await started.exited;

      expect(pieces).toEqual(["out:ready\n", "err:warn\n"]);
      expect(port.spawned[0]?.env).toMatchObject({
        VERDIKT_PORT: "4300",
        VERDIKT_PROCESS_ID: started.id,
      });
      expect(started.environment).toEqual(port.spawned[0]?.env);
      expect(registry.state?.processes).toEqual([
        expect.objectContaining({
          id: started.id,
          owner: { kind: "worktree", id: "task-1" },
        }),
      ]);
      expect(port.rows.some((row) => row.pid === 7100)).toBe(true);
    });

    it("refuses to start once stopping", async () => {
      await boot();
      await service.stopAll();

      await expect(service.start(INPUT)).rejects.toThrow("stopping");
    });
  });

  describe("every way out goes through the reap", () => {
    it("kills what is left when the process exits by itself", async () => {
      await boot();
      const { pid, exited } = await service.start(INPUT);
      port.addRow({ pid: 7000, ppid: pid, pgid: pid });
      await vi.waitFor(() => {
        expect(registry.state?.processes[0]?.tree.members).toHaveLength(1);
      });

      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;

      await vi.waitFor(() => {
        expect(port.rows.some((row) => row.pid === 7000)).toBe(false);
        expect(registry.state?.processes).toEqual([]);
      });
    });

    it("kills what stayed in the group of a process that exited before any scan", async () => {
      await boot();
      const { pid, exited } = await service.start({
        ...INPUT,
        afterExit: "reap",
      });
      port.addRow({ pid: 7000, ppid: 1, pgid: pid });

      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;

      await vi.waitFor(() => {
        expect(port.rows.some((row) => row.pid === 7000)).toBe(false);
      });
    });

    it.each([
      { title: "in its group", isMarked: false },
      { title: "under its marker alone", isMarked: true },
    ])(
      "kills what a process left $title when the table cannot be read twice in a row as it exits",
      async ({ isMarked }) => {
        await boot();
        const { id, pid, exited } = await service.start(INPUT);
        port.addRow({ pid: 7000, ppid: 1, pgid: isMarked ? 7000 : pid });
        port.details.set(7000, {
          command: "server",
          cwd: CWD,
          marker: isMarked ? id : null,
        });
        failReadsUntilLooksFailed(1);

        port.exit(pid, { code: 0, signal: null, error: null });
        await exited;

        expect(port.rows.some((row) => row.pid === 7000)).toBe(false);
        expect(registry.state?.processes).toEqual([]);
      },
    );

    it("keeps on record a process whose escapees could never be looked for", async () => {
      await boot();
      const { id, pid, exited } = await service.start(INPUT);
      port.addRow({ pid: 7000, ppid: 1, pgid: 7000 });
      port.details.set(7000, { command: "server", cwd: CWD, marker: id });
      failReadsUntilLooksFailed(3);

      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;

      expect(registry.state?.processes.map((entry) => entry.id)).toEqual([id]);
      await expect(
        service.closeFolders({ folders: [CWD], apart: [] }),
      ).resolves.toBe(true);
      expect(port.rows.some((row) => row.pid === 7000)).toBe(false);
    });

    it("kills an escapee no scan saw, by its marker, on a normal reap", async () => {
      await boot();
      const { id } = await service.start(INPUT);
      port.addRow({ pid: 7000, ppid: 1, pgid: 7000 });
      port.details.set(7000, { command: "x", cwd: "/elsewhere", marker: id });

      await service.reap(id);

      expect(port.rows.some((row) => row.pid === 7000)).toBe(false);
    });

    it("spares an orphan without the marker on a normal reap", async () => {
      await boot();
      const { id } = await service.start(INPUT);
      port.addRow({ pid: 7000, ppid: 1, pgid: 7000 });
      port.details.set(7000, { command: "x", cwd: CWD, marker: null });

      await service.reap(id);

      expect(port.rows.some((row) => row.pid === 7000)).toBe(true);
    });

    it("stops a start still in flight before shutting down", async () => {
      await boot();
      const table = Promise.withResolvers<ProcessRow[]>();
      vi.spyOn(port, "readTable").mockReturnValueOnce(table.promise);
      const starting = service.start(INPUT);
      await vi.waitFor(() => {
        expect(port.spawned).toHaveLength(1);
      });

      const stopped = service.stopAll();
      table.resolve([...port.rows]);
      const { pid } = await starting;
      await stopped;

      expect(port.rows.map((row) => row.pid)).not.toContain(pid);
      expect(registry.state?.processes).toEqual([]);
    });

    it("stops a process whose start time cannot be read", async () => {
      await boot();
      const readTable = vi
        .spyOn(port, "readTable")
        .mockRejectedValue(new Error("no table"));

      await expect(service.start(INPUT)).rejects.toThrow("cannot be read");

      readTable.mockRestore();
      expect(port.signals.at(-1)?.signal).toBe("SIGKILL");
      expect(port.rows.map((row) => row.pid)).toEqual([4242]);
    });

    it("leaves what a launch script left, until its owner is stopped", async () => {
      await boot();
      const owner = { kind: "worktree" as const, id: "tree-1" };
      const { pid, exited } = await service.start({
        ...INPUT,
        owner,
        afterExit: "keep",
      });
      port.addRow({ pid: 7000, ppid: pid, pgid: 7000 });
      await vi.waitFor(() => {
        expect(registry.state?.processes[0]?.tree.members).toHaveLength(1);
      });

      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });

      expect(port.rows.some((row) => row.pid === 7000)).toBe(true);

      await expect(service.reapOwner(owner)).resolves.toEqual(["killed"]);
      expect(port.rows.some((row) => row.pid === 7000)).toBe(false);
    });

    it("forgets a kept process once nothing is left of it", async () => {
      await boot();
      const { pid, exited } = await service.start({
        ...INPUT,
        afterExit: "keep",
      });

      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;

      await vi.waitFor(() => {
        expect(registry.state?.processes).toEqual([]);
      });
    });

    it("forgets the timeout of a kept process once it exits, and spares what it left", async () => {
      await boot();
      const { pid, exited } = await service.start({
        ...INPUT,
        afterExit: "keep",
        timeoutMs: 25,
      });
      port.addRow({ pid: 7000, ppid: 1, pgid: pid });
      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;

      await new Promise((resolve) => {
        setTimeout(resolve, 60);
      });

      expect(port.signals).toEqual([]);
    });

    it("reaps on timeout", async () => {
      await boot();
      const { pid } = await service.start({ ...INPUT, timeoutMs: 5 });

      await vi.waitFor(() => {
        expect(port.rows.some((row) => row.pid === pid)).toBe(false);
        expect(registry.state?.processes).toEqual([]);
      });
    });

    it("stops everything on shutdown", async () => {
      await boot();
      const one = await service.start(INPUT);
      const two = await service.start(INPUT);

      await service.beforeApplicationShutdown();

      expect(port.rows.map((row) => row.pid)).not.toContain(one.pid);
      expect(port.rows.map((row) => row.pid)).not.toContain(two.pid);
      expect(registry.state?.processes).toEqual([]);
    });
  });

  describe("readOutput", () => {
    const READ = {
      owner: { kind: "open-in" as const, id: "detected-apps" },
      command: "/usr/bin/osascript",
      args: ["-l", "JavaScript"],
      cwd: "/",
      timeoutMs: 1000,
    };

    it("answers what the command wrote, with the process on record until it is gone", async () => {
      await boot(null, (fake) => {
        fake.answer(READ, "com.apple.finder\n");
      });

      const writes = vi.spyOn(registry, "write");

      await expect(service.readOutput(READ)).resolves.toEqual({
        exit: { code: 0, signal: null, error: null },
        output: "com.apple.finder\n",
      });
      expect(
        writes.mock.calls.some(([written]) =>
          written.processes.some((entry) => entry.owner.kind === "open-in"),
        ),
      ).toBe(true);
      expect(registry.state?.processes).toEqual([]);
      expect(port.spawned[0]?.env.VERDIKT_PROCESS_ID).toEqual(
        expect.any(String),
      );
    });

    it("reaps the whole group of a command that outlives its time", async () => {
      await boot();

      const output = await service.readOutput({ ...READ, timeoutMs: 5 });

      expect(output).toEqual({
        exit: { code: null, signal: "SIGTERM", error: null },
        output: "",
      });
      expect(port.signals[0]).toEqual({
        target: { pgid: FIRST_SPAWNED_PID },
        signal: "SIGTERM",
      });
      expect(registry.state?.processes).toEqual([]);
    });
  });

  describe("openDialogue", () => {
    const DIALOGUE = {
      owner: { kind: "claude-code" as const, id: "models" },
      command: "/usr/bin/claude",
      args: ["-p"],
      cwd: "/",
      timeoutMs: 1000,
    };

    function open(exitsOnEnd: boolean): {
      pieces: string[];
      opening: ReturnType<ProcessService["openDialogue"]>;
    } {
      port.answerDialogue(DIALOGUE, {
        reply: (line) => [{ stream: "out", text: `heard ${line}\n` }],
        code: 0,
        exitsOnEnd,
      });
      const pieces: string[] = [];
      const opening = service.openDialogue({
        ...DIALOGUE,
        onOutput: (piece) => pieces.push(decode(piece.bytes)),
      });
      return { pieces, opening };
    }

    it("writes to the process, follows what it answers, and reaps it once it exits at the end of its input", async () => {
      await boot();
      const { pieces, opening } = open(true);
      const dialogue = await opening;

      dialogue.write("one\n");
      await vi.waitFor(() => {
        expect(pieces).toEqual(["heard one\n"]);
      });
      expect(service.isOwnerLive(DIALOGUE.owner)).toBe(true);
      dialogue.end();

      await expect(dialogue.exited).resolves.toEqual({
        code: 0,
        signal: null,
        error: null,
      });
      expect(port.written(dialogue.pid)).toEqual(["one\n"]);
      expect(registry.state?.processes).toEqual([]);
      dialogue.write("late\n");
      expect(port.written(dialogue.pid)).toEqual(["one\n"]);
    });

    it("keeps a process open past the end of its input until its caller reaps it", async () => {
      await boot();
      const dialogue = await open(false).opening;

      dialogue.end();
      await Promise.resolve();

      expect(service.isOwnerLive(DIALOGUE.owner)).toBe(true);
      await service.reap(dialogue.id);
      await expect(dialogue.exited).resolves.toMatchObject({
        signal: "SIGTERM",
      });
      expect(registry.state?.processes).toEqual([]);
    });

    it("reaps the whole group of a dialogue that outlives its time", async () => {
      await boot();

      const dialogue = await service.openDialogue({
        ...DIALOGUE,
        timeoutMs: 5,
        onOutput: () => {},
      });

      await expect(dialogue.exited).resolves.toMatchObject({
        signal: "SIGTERM",
      });
      expect(port.signals[0]).toEqual({
        target: { pgid: FIRST_SPAWNED_PID },
        signal: "SIGTERM",
      });
      expect(registry.state?.processes).toEqual([]);
    });

    it("refuses to open once stopping", async () => {
      await boot();
      await service.stopAll();

      await expect(open(true).opening).rejects.toThrow("stopping");
      expect(port.spawned).toEqual([]);
    });
  });

  describe("run", () => {
    const RUN = {
      owner: { kind: "git" as const, id: "rev-parse" },
      command: "/usr/bin/git",
      args: ["rev-parse", "--show-toplevel"],
      cwd: "/work/repo",
      env: { PATH: "/usr/bin", GIT_TERMINAL_PROMPT: "0" },
      timeoutMs: 1000,
      maxBytes: 1024,
    };

    it("answers the exit code and both streams of a command that fails, with the process on record until it is gone", async () => {
      await boot(null, (fake) => {
        fake.answerRun(RUN, {
          code: 128,
          output: "",
          stderr: "fatal: not a git repository",
        });
      });
      const writes = vi.spyOn(registry, "write");

      const output = await service.run(RUN);

      expect({
        exit: output.exit,
        output: decode(output.output),
        stderr: decode(output.stderr),
        truncated: output.truncated,
        timedOut: output.timedOut,
      }).toEqual({
        exit: { code: 128, signal: null, error: null },
        output: "",
        stderr: "fatal: not a git repository",
        truncated: false,
        timedOut: false,
      });
      expect(
        writes.mock.calls.some(([written]) =>
          written.processes.some((entry) => entry.owner.kind === "git"),
        ),
      ).toBe(true);
      expect(registry.state?.processes).toEqual([]);
    });

    it("gives the command the input of its caller", async () => {
      await boot();
      port.answerRun(RUN, { output: (input) => `read ${input}` });

      const { output } = await service.run({
        ...RUN,
        input: new TextEncoder().encode("a.ts"),
      });

      expect(decode(output)).toBe("read a.ts");
    });

    it("says it cut an output past the cap", async () => {
      await boot(null, (fake) => {
        fake.answerRun(RUN, { output: "x".repeat(2000) });
      });

      const output = await service.run(RUN);

      expect(output.output).toHaveLength(1024);
      expect(output.truncated).toBe(true);
    });

    it("reaps a command that outlives its time and says it timed out", async () => {
      await boot();

      const output = await service.run({ ...RUN, timeoutMs: 5 });

      expect(output.exit).toEqual({
        code: null,
        signal: "SIGTERM",
        error: null,
      });
      expect(output.timedOut).toBe(true);
      expect(port.signals[0]).toEqual({
        target: { pgid: FIRST_SPAWNED_PID },
        signal: "SIGTERM",
      });
      expect(registry.state?.processes).toEqual([]);
    });

    it("reaps a command whose caller stopped waiting, without calling it a timeout", async () => {
      await boot();
      const caller = new AbortController();

      const running = service.run({
        ...RUN,
        timeoutMs: 60_000,
        signal: caller.signal,
      });
      await vi.waitUntil(() => port.spawned.length === 1);
      caller.abort();
      const output = await running;

      expect(output.exit.signal).toBe("SIGTERM");
      expect(output.timedOut).toBe(false);
    });

    it("refuses to start for a caller that already stopped waiting", async () => {
      await boot();
      const caller = new AbortController();
      caller.abort();

      await expect(
        service.run({ ...RUN, signal: caller.signal }),
      ).rejects.toThrow("the caller stopped waiting");
      expect(port.spawned).toEqual([]);
    });

    it("waits for the shell, unless its caller said the command goes before it", async () => {
      const answer = Promise.withResolvers<ShellReadResult>();
      await bootReadingShell([answer.promise]);
      port.answerRun(RUN, {});
      port.answerRun({ ...RUN, command: "/early" }, {});

      const waiting = service.run(RUN);
      await service.run({ ...RUN, command: "/early", beforeShell: true });

      expect(port.spawned.map(({ command }) => command)).toEqual(["/early"]);
      answer.resolve({ ok: true, env: { PATH: "/shell/bin" } });
      await waiting;
      expect(port.spawned).toHaveLength(2);
    });

    it("gives the command the environment its caller chose and the registry marker, and nothing of the login shell", async () => {
      await bootReadingShell([
        Promise.resolve<ShellReadResult>({
          ok: true,
          env: { PATH: "/shell/bin", SECRET_FROM_SHELL: "leak" },
        }),
      ]);
      port.answerRun(RUN, {});

      await service.run(RUN);

      expect(port.spawned[0]?.env).toEqual({
        PATH: "/usr/bin",
        GIT_TERMINAL_PROMPT: "0",
        VERDIKT_PROCESS_ID: expect.any(String),
      });
    });
  });

  describe("reap", () => {
    it("is idempotent", async () => {
      await boot();
      const { id } = await service.start(INPUT);
      port.signals.length = 0;

      const results = await Promise.all([service.reap(id), service.reap(id)]);

      expect(results).toEqual(["killed", "killed"]);
      expect(port.signals).toHaveLength(1);
      await expect(service.reap(id)).resolves.toBe("dead");
    });

    it("only touches the owner it was asked to stop", async () => {
      await boot();
      const one = await service.start(INPUT);
      const other = await service.start({
        ...INPUT,
        owner: { kind: "session", id: "session-2" },
      });

      await service.reapOwner(INPUT.owner);

      expect(port.rows.map((row) => row.pid)).not.toContain(one.pid);
      expect(port.rows.map((row) => row.pid)).toContain(other.pid);
    });

    it("sends SIGKILL to what ignores SIGTERM", async () => {
      await boot();
      const { id, pid } = await service.start(INPUT);
      port.stubborn.add(pid);
      port.signals.length = 0;

      await expect(service.reap(id)).resolves.toBe("killed");

      expect(port.signals.map((sent) => sent.signal)).toEqual([
        "SIGTERM",
        "SIGKILL",
      ]);
    });

    it("keeps what it cannot confirm gone, and tells the watchdog", async () => {
      await boot();
      const { id, pid } = await service.start(INPUT);
      port.unkillable.add(pid);

      await expect(service.reap(id)).resolves.toBe("unconfirmed");

      expect(registry.state?.processes.map((entry) => entry.id)).toEqual([id]);
      expect(watchdog.lastTrees?.[0]?.root.pid).toBe(pid);
      expect(messages()).toContain("process could not be confirmed gone");
      port.unkillable.clear();
    });

    it("keeps saying unconfirmed while the process is still there", async () => {
      await boot();
      const { id, pid } = await service.start(INPUT);
      port.unkillable.add(pid);

      await expect(service.reap(id)).resolves.toBe("unconfirmed");
      await expect(service.reap(id)).resolves.toBe("unconfirmed");

      expect(port.rows.some((row) => row.pid === pid)).toBe(true);
      port.unkillable.clear();
    });

    it("says unconfirmed for what the start-up cleanup could not stop", async () => {
      const old = leftover(7000);
      await boot(state([old]), (fake) => {
        fake.addRow({ pid: 7000, startedAtSeconds: 1500 });
        fake.unkillable.add(7000);
      });

      await expect(service.reap(old.id)).resolves.toBe("unconfirmed");
      port.unkillable.clear();
    });

    it("closes a folder to new launches, but those of the owners set apart, until it is opened", async () => {
      await boot();
      const folders = [CWD];

      await expect(
        service.closeFolders({ folders, apart: ["git"] }),
      ).resolves.toBe(true);
      await expect(service.start(INPUT)).rejects.toThrow(
        "a process cannot start in a folder that is being removed",
      );
      const owner = { kind: "git" as const, id: "git" };
      const read = await service.start({ ...INPUT, owner });
      await expect(
        service.closeFolders({ folders, apart: ["git"] }),
      ).resolves.toBe(true);
      await expect(service.closeFolders({ folders, apart: [] })).resolves.toBe(
        false,
      );
      await service.reap(read.id);
      service.openFolders(folders);

      const { id } = await service.start(INPUT);
      await expect(
        service.closeFolders({ folders, apart: ["git"] }),
      ).resolves.toBe(false);
      await service.reap(id);
    });

    it("looks again at what it could not confirm gone in a folder before it says the folder is held", async () => {
      await boot();
      const { id, pid } = await service.start(INPUT);
      port.unkillable.add(pid);
      await service.reap(id);
      const closure = { folders: [CWD], apart: [] };

      await expect(service.closeFolders(closure)).resolves.toBe(false);
      port.unkillable.clear();
      port.remove(pid);

      await expect(service.closeFolders(closure)).resolves.toBe(true);
      expect(registry.state?.processes).toEqual([]);
    });

    it("holds a folder while a start of the host before could not be looked for, and looks again when asked", async () => {
      const { id, owner, cwd } = leftover(7000);
      await boot();
      registry.state = { ...state([]), intents: [{ id, owner, cwd }] };
      const reading = vi
        .spyOn(port, "readTable")
        .mockRejectedValue(new Error("ps failed"));
      service.onApplicationBootstrap();
      await service.whenReady();
      const closure = { folders: [cwd], apart: [] };

      await expect(service.closeFolders(closure)).resolves.toBe(false);
      reading.mockRestore();

      await expect(service.closeFolders(closure)).resolves.toBe(true);
      expect(registry.state?.intents).toEqual([]);
    });

    it("stops what a root leaves in its group as it obeys the stop", async () => {
      await boot();
      const { id, pid } = await service.start(INPUT);
      const kill = port.signal.bind(port);
      vi.spyOn(port, "signal").mockImplementation((target, signal) => {
        const outcome = kill(target, signal);
        if (signal === "SIGTERM" && port.signals.length === 1) {
          port.addRow({ pid: 7300, ppid: 1, pgid: pid });
        }
        return outcome;
      });

      await expect(service.reap(id)).resolves.toBe("killed");

      expect(port.rows.map((row) => row.pid)).not.toContain(7300);
    });

    it("stops what stayed in the group of a root that died before its exit was heard", async () => {
      await boot();
      const { id, pid } = await service.start(INPUT);
      port.remove(pid);
      port.addRow({ pid: 7300, ppid: 1, pgid: pid });

      await service.reap(id);

      expect(port.rows.map((row) => row.pid)).not.toContain(7300);
    });

    it("says dead for an id it never knew", async () => {
      await boot();

      await expect(service.reap("never-started")).resolves.toBe("dead");
    });

    it("says dead once a stopped process has been forgotten", async () => {
      await boot();
      const { id } = await service.start(INPUT);

      await expect(service.reap(id)).resolves.toBe("killed");
      await expect(service.reap(id)).resolves.toBe("dead");
    });

    it("never collapses an unreadable table into dead", async () => {
      await boot();
      const { id } = await service.start(INPUT);
      port.tableFailure = "no table";

      await expect(service.reap(id)).resolves.toBe("unconfirmed");

      expect(registry.state?.processes.map((entry) => entry.id)).toEqual([id]);
      port.tableFailure = null;
    });

    it("does not signal a pid that was reused", async () => {
      await boot();
      const { id, pid } = await service.start(INPUT);
      port.remove(pid);
      port.addRow({ pid, startedAtSeconds: port.now + 100 });
      port.signals.length = 0;

      await expect(service.reap(id)).resolves.toBe("dead");

      expect(port.signals).toEqual([]);
    });
  });

  describe("a session's reap", () => {
    it("hangs up first, which is enough for a process that obeys it", async () => {
      await boot();
      const { id } = await service.start({ ...INPUT, owner: SESSION });
      port.signals.length = 0;

      await expect(service.reap(id)).resolves.toBe("killed");

      expect(port.signals.map((sent) => sent.signal)).toEqual(["SIGHUP"]);
    });

    it("hangs up, then stops politely, then kills what ignores both, through its owner", async () => {
      await boot();
      const { pid } = await service.start({ ...INPUT, owner: SESSION });
      port.stubborn.add(pid);
      port.signals.length = 0;

      await expect(service.reapOwner(SESSION)).resolves.toEqual(["killed"]);

      expect(port.signals.map((sent) => sent.signal)).toEqual([
        "SIGHUP",
        "SIGTERM",
        "SIGKILL",
      ]);
    });

    it.each(["reap", "stop of the app"])(
      "tells what runs the program before it signals it, on a %s",
      async (stop) => {
        await boot();
        const ready = Promise.withResolvers<void>();
        const beforeStop = vi.fn(() => ready.promise);
        await service.startThrough(
          { ...INPUT, owner: SESSION, beforeStop },
          (env) => port.spawn({ ...INPUT, env }),
        );
        port.signals.length = 0;

        const stopped =
          stop === "reap" ? service.reapOwner(SESSION) : service.stopAll();
        await vi.waitFor(() => {
          expect(beforeStop).toHaveBeenCalledOnce();
        });
        expect(port.signals).toEqual([]);

        ready.resolve();
        await stopped;
        await vi.waitFor(() => {
          expect(port.signals).toHaveLength(1);
        });
      },
    );

    it("still stops the program when what runs it cannot be told", async () => {
      await boot();
      await service.startThrough(
        {
          ...INPUT,
          owner: SESSION,
          beforeStop: () => Promise.reject(new Error("gone")),
        },
        (env) => port.spawn({ ...INPUT, env }),
      );

      await expect(service.reapOwner(SESSION)).resolves.toEqual(["killed"]);

      expect(messages()).toContain(
        "a process is stopped without its last screen",
      );
    });

    it("tells nothing when the program ended by itself", async () => {
      await boot();
      const beforeStop = vi.fn(() => Promise.resolve());
      const { pid, exited } = await service.startThrough(
        { ...INPUT, owner: SESSION, beforeStop },
        (env) => port.spawn({ ...INPUT, env }),
      );

      port.exit(pid, { code: 0, signal: null, error: null });
      await exited;

      expect(beforeStop).not.toHaveBeenCalled();
    });

    it("never hangs up another owner's process", async () => {
      await boot();
      const { pid } = await service.start(INPUT);
      port.stubborn.add(pid);
      port.signals.length = 0;

      await service.reapOwner(INPUT.owner);

      expect(port.signals.map((sent) => sent.signal)).toEqual([
        "SIGTERM",
        "SIGKILL",
      ]);
    });

    it("never hangs up when the app stops", async () => {
      await boot();
      const { pid } = await service.start({ ...INPUT, owner: SESSION });
      port.stubborn.add(pid);
      port.signals.length = 0;

      await service.stopAll();

      expect(port.signals.map((sent) => sent.signal)).toEqual([
        "SIGTERM",
        "SIGKILL",
      ]);
    });

    it("does not signal a pid that was reused", async () => {
      await boot();
      const { id, pid } = await service.start({ ...INPUT, owner: SESSION });
      port.remove(pid);
      port.addRow({ pid, startedAtSeconds: port.now + 100 });
      port.signals.length = 0;

      await expect(service.reap(id)).resolves.toBe("dead");

      expect(port.signals).toEqual([]);
    });
  });

  describe("the reap of what runs in a pty", () => {
    it("hangs up first, whoever owns it", async () => {
      const { id } = await startInPty();

      await expect(service.reap(id)).resolves.toBe("killed");

      expect(signals()).toEqual(["SIGHUP"]);
    });

    it("stops politely, then kills, what ignores the hang-up", async () => {
      const { id, pid } = await startInPty();
      port.stubborn.add(pid);

      await expect(service.reap(id)).resolves.toBe("killed");

      expect(signals()).toEqual(["SIGHUP", "SIGTERM", "SIGKILL"]);
    });

    it("hangs up when the app stops, with no wait of its own before the polite stop", async () => {
      const { pid } = await startInPty();
      port.stubborn.add(pid);
      const options = vi.spyOn(ProcessReaperService.prototype, "reap");

      await service.stopAll();

      expect(signals()).toEqual(["SIGHUP", "SIGTERM", "SIGKILL"]);
      expect(options.mock.calls.map(([, { hangupMs }]) => hangupMs)).toEqual([
        0,
      ]);
      options.mockRestore();
    });

    it("keeps a session's steps when the app stops, without a hang-up", async () => {
      const { pid } = await startInPty(SESSION);
      port.stubborn.add(pid);

      await service.stopAll();

      expect(signals()).toEqual(["SIGTERM", "SIGKILL"]);
    });

    it("does not signal a pid that was reused", async () => {
      const { id, pid } = await startInPty();
      port.remove(pid);
      port.addRow({ pid, startedAtSeconds: port.now + 100 });

      await expect(service.reap(id)).resolves.toBe("dead");

      expect(signals()).toEqual([]);
    });
  });

  describe("stopping", () => {
    it("does not wait for a longer reap already running", async () => {
      await boot();
      const { id, pid } = await service.start({ ...INPUT, afterExit: "keep" });
      port.stubborn.add(pid);
      let reapDone = false;
      const reaping = service.reap(id, 2000).then((outcome) => {
        reapDone = true;
        return outcome;
      });
      await vi.waitFor(() => {
        expect(port.signals).toHaveLength(1);
      });

      await service.stopAll();

      expect(reapDone).toBe(false);
      expect(registry.state?.processes.map((entry) => entry.id)).toEqual([id]);
      port.exit(pid, { code: null, signal: "SIGTERM", error: null });
      await expect(reaping).resolves.toBe("killed");
    });

    it("still stops what ignores SIGTERM within the shutdown budget", async () => {
      await boot();
      const { pid } = await service.start({ ...INPUT, afterExit: "keep" });
      port.stubborn.add(pid);

      await service.stopAll();

      expect(port.signals.map((entry) => entry.signal)).toEqual([
        "SIGTERM",
        "SIGKILL",
      ]);
      expect(registry.state?.processes).toEqual([]);
    });

    it("does not scan again after a start that was in flight", async () => {
      await boot();
      const table = holdTableReads(port);
      table.hold = 1;
      const starting = service.start(INPUT);
      await table.whenHeld(1);
      const interval = vi.spyOn(globalThis, "setInterval");

      const stopped = service.stopAll();
      table.release();
      await starting;
      await stopped;

      expect(interval).not.toHaveBeenCalled();
      interval.mockRestore();
    });

    it("writes nothing once stopped during the start-up cleanup", async () => {
      const old = leftover(7000);
      await boot();
      port.addRow({ pid: 7000, startedAtSeconds: 1500 });
      port.stubborn.add(7000);
      registry.state = state([old]);
      const write = vi.spyOn(registry, "write");
      service.onApplicationBootstrap();

      await service.stopAll();
      const writesAtStop = write.mock.calls.length;
      await service.whenReady();

      expect(write).toHaveBeenCalledTimes(writesAtStop);
      expect(registry.state?.processes.map((entry) => entry.id)).toEqual([
        old.id,
      ]);
    });

    it("keeps the intents of the start before when stopped during the start-up cleanup", async () => {
      const { id, owner, cwd } = leftover(7000);
      await boot();
      registry.state = { ...state([]), intents: [{ id, owner, cwd }] };
      service.onApplicationBootstrap();

      await service.stopAll();
      await service.whenReady();

      expect(registry.state?.intents).toEqual([{ id, owner, cwd }]);
    });
  });

  describe("snapshot", () => {
    it("gives the table it read and the members of each process it records, by owner, read from that same table", async () => {
      await boot();
      const script = await service.start(INPUT);
      const agent = await service.start({ ...INPUT, owner: SESSION });
      port.addRow({ pid: 7000, ppid: script.pid, pgid: 7000 });

      const snapshot = await service.snapshot();

      expect(snapshot.rows.map((row) => row.pid)).toEqual(
        expect.arrayContaining([script.pid, agent.pid, 7000]),
      );
      expect(snapshot.owned).toEqual([
        {
          owner: INPUT.owner,
          members: [
            { pid: script.pid, startedAtSeconds: port.now },
            { pid: 7000, startedAtSeconds: port.now },
          ],
        },
        {
          owner: SESSION,
          members: [{ pid: agent.pid, startedAtSeconds: port.now }],
        },
      ]);
    });

    it("leaves out a zombie and a process another one took the pid of", async () => {
      await boot();
      const script = await service.start(INPUT);
      port.addRow({ pid: 7000, ppid: script.pid, pgid: 7000 }).isZombie = true;
      port.remove(script.pid);
      port.addRow({ pid: script.pid, startedAtSeconds: port.now + 60 });

      const snapshot = await service.snapshot();

      expect(snapshot.owned).toEqual([{ owner: INPUT.owner, members: [] }]);
      expect(snapshot.rows.map((row) => row.pid)).not.toContain(7000);
    });
  });

  describe("changed", () => {
    it("waits for the next change of the record, each time", async () => {
      await boot();
      const seen: string[] = [];
      const watching = service.changed().then(() => seen.push("start"));
      await new Promise((resolve) => setImmediate(resolve));
      expect(seen).toEqual([]);

      const { id } = await service.start(INPUT);
      await watching;
      const reaped = service.changed().then(() => seen.push("reap"));
      await new Promise((resolve) => setImmediate(resolve));
      expect(seen).toEqual(["start"]);

      await service.reap(id);
      await reaped;

      expect(seen).toEqual(["start", "reap"]);
    });
  });

  describe("the watchdog", () => {
    it("is restarted when it dies, with the current list", async () => {
      await boot();
      const { pid } = await service.start(INPUT);
      watchdog.forgetTrees();

      watchdog.die();

      await vi.waitFor(() => {
        expect(watchdog.starts).toBe(2);
      });
      expect(watchdog.lastTrees?.map((tree) => tree.root.pid)).toEqual([pid]);
      expect(port.rows.map((row) => row.pid)).toContain(pid);
    });

    it("is not restarted once the host stopped", async () => {
      await boot();
      await service.start(INPUT);
      await service.stopAll();

      watchdog.die();
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });

      expect(watchdog.starts).toBe(1);
    });

    it("keeps the session running when it cannot start", async () => {
      await boot();
      watchdog.failure = "spawn failed";

      const { pid } = await service.start(INPUT);

      expect(port.rows.map((row) => row.pid)).toContain(pid);
      expect(messages()).toContain("process watchdog could not start");
      watchdog.failure = null;
    });
  });

  describe("bootstrap", () => {
    it("has the real adapter loaded before it bootstraps", async () => {
      const order: string[] = [];
      const slowFailure = async (): Promise<never> => {
        await new Promise((resolve) => {
          setTimeout(resolve, 5);
        });
        order.push("loaded");
        throw new Error("koffi missing");
      };
      vi.spyOn(SysctlProcessTableClient.prototype, "load").mockImplementation(
        slowFailure,
      );
      vi.spyOn(ProcfsProcessTableClient.prototype, "load").mockImplementation(
        slowFailure,
      );
      const bootstrap = ProcessService.prototype.onApplicationBootstrap;
      vi.spyOn(
        ProcessService.prototype,
        "onApplicationBootstrap",
      ).mockImplementation(function (this: ProcessService) {
        order.push("bootstrapped");
        bootstrap.call(this);
      });
      ({ module, logger } = await createCoreTestingModule({
        dialect: new InMemoryDatabaseDialectAdapter(),
        imports: [CoreProcessModule.forRoot({ watchdogArgs: [] })],
        overrides: [
          {
            provide: PROCESS_REGISTRY_PORT,
            useValue: new InMemoryProcessRegistryAdapter(),
          },
          { provide: WATCHDOG_PORT, useValue: new FakeWatchdogAdapter() },
        ],
      }));
      service = module.get(ProcessService);

      await module.init();
      await service.whenReady();
      vi.restoreAllMocks();

      expect(order).toEqual(["loaded", "bootstrapped"]);
      expect(messages()).toContain("process table falls back to ps");
    });
  });
});
