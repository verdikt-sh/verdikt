import { spawn } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, uptime } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";

import type { TestingModule } from "@nestjs/testing";
import { FileProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/file-process-registry.adapter";
import { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import {
  PROCESS_REGISTRY_PORT,
  type ProcessRegistryPort,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { NodeProcessAdapter } from "@repo/core/modules/process/adapters/process/node-process.adapter";
import { PROCESS_PORT } from "@repo/core/modules/process/adapters/process/process.port";
import { ProcfsProcessTableClient } from "@repo/core/modules/process/adapters/process/procfs-process-table.client";
import { PsProcessTableClient } from "@repo/core/modules/process/adapters/process/ps-process-table.client";
import { SysctlProcessTableClient } from "@repo/core/modules/process/adapters/process/sysctl-process-table.client";
import { FakeWatchdogAdapter } from "@repo/core/modules/process/adapters/watchdog/fake-watchdog.adapter";
import {
  WATCHDOG_PORT,
  type WatchdogLink,
  type WatchdogPort,
} from "@repo/core/modules/process/adapters/watchdog/watchdog.port";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { WatchdogRunner } from "@repo/core/modules/process/watchdog/watchdog.runner";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  InMemoryDatabaseDialectAdapter,
  FakeLoggerAdapter,
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUNS = Number(process.env.VERDIKT_PROCESS_RACE_RUNS ?? 25);
const SCAN_MS = Number(process.env.VERDIKT_PROCESS_RACE_SCAN_MS ?? 10);
const WAIT_LIMIT_MS = 10_000 + 4 * SCAN_MS;
const LEAVES_A_CHILD = '/bin/sleep 30 & echo $! > "$0"';
const OWNER = { kind: "session" as const, id: "session-1" };
const READER = { kind: "open-in" as const, id: "detected-apps" };
const HANGUP_MS = 300;
const GRACE_MS = 1000;
const OBEYS_HANGUP =
  'trap \'echo hangup >> "$0"; exit 0\' HUP; trap \'echo term >> "$0"\' TERM; echo ready > "$0"; while :; do /bin/sleep 1; done';
const IGNORES_HANGUP_AND_TERM =
  "trap '' HUP TERM; echo ready > \"$0\"; exec /bin/sleep 30";
const SAVES_ON_HANGUP =
  'trap \'echo hangup >> "$0"; /bin/sleep 0.2; echo saved >> "$0"; exit 0\' HUP; trap \'echo term >> "$0"\' TERM; echo ready > "$0"; while :; do /bin/sleep 0.05; done';
const WRAPS_AN_AGENT_AND_LEAVES_AN_ORPHAN = [
  `/bin/sh -c '(trap "" HUP; exec /bin/sleep 30) & echo $! > "$0"' "$1"`,
  '/bin/sh -c "$2" "$0"',
  ":",
].join("; ");
const OPENER = { kind: "open-in" as const, id: "zed" };
const STAND_IN = [
  'const { spawn } = require("node:child_process");',
  'const { writeFileSync } = require("node:fs");',
  'const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });',
  "writeFileSync(process.argv[1], String(child.pid));",
  "const life = Number(process.argv[2]);",
  "if (life > 0) setTimeout(() => process.exit(0), life);",
  "else setInterval(() => {}, 1000);",
].join("\n");
const LEAVES_AN_ESCAPEE = [
  'const { spawn } = require("node:child_process");',
  'const { writeFileSync } = require("node:fs");',
  'const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });',
  "child.unref();",
  "writeFileSync(process.argv[1], String(child.pid));",
].join("\n");
const NATIVE_TABLES: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "sysctl",
  linux: "procfs",
};
const NATIVE_TABLE = NATIVE_TABLES[process.platform] ?? null;
const TABLES = NATIVE_TABLE === null ? ["ps"] : ["ps", NATIVE_TABLE];

function kill(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    return;
  }
}

async function isListed(pid: number): Promise<boolean> {
  const rows = await new PsProcessTableClient().read();
  return rows.some((row) => row.pid === pid);
}

class InProcessWatchdog implements WatchdogPort {
  public readonly logs: string[] = [];
  public readonly exited = Promise.withResolvers<number>();
  private input: PassThrough | null = null;

  public constructor(private readonly port: NodeProcessAdapter) {}

  public start(): WatchdogLink {
    const input = new PassThrough();
    this.input = input;
    new WatchdogRunner(
      {
        readTable: () => this.port.readTable(),
        signal: (target, signal) => this.port.signal(target, signal),
        selfPid: () => this.port.selfPid(),
      },
      {
        input,
        readParentPid: () => process.ppid,
        log: (message) => this.logs.push(message),
        exit: (code) => {
          this.exited.resolve(code);
        },
        parentPollMs: 50,
        graceMs: 1000,
        killWaitMs: 500,
        pollMs: 20,
        tableRetryMs: 50,
      },
    ).run();
    return {
      send: (trees) => input.write(`${JSON.stringify({ trees })}\n`),
    };
  }

  public closeLink(): void {
    this.input?.end();
  }
}

describe.each(TABLES)("ProcessService on real processes, with %s", (table) => {
  let directory: string;
  let module: TestingModule;
  let port: NodeProcessAdapter;
  let service: ProcessService;
  let captured: number[];
  let hangupMs: number;

  async function boot(
    registry: ProcessRegistryPort = new InMemoryProcessRegistryAdapter(),
    watchdogOf: (real: NodeProcessAdapter) => WatchdogPort = () =>
      new FakeWatchdogAdapter(),
  ): Promise<void> {
    port = new NodeProcessAdapter(new FakeLoggerAdapter(), hostPlatform());
    if (table !== "ps") {
      await port.onModuleInit();
    }
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      env: { VERDIKT_SHELL_ENV: "skip" },
      imports: [
        CoreProcessModule.forRoot({
          watchdogArgs: [],
          timings: {
            scanMs: SCAN_MS,
            hangupMs,
            graceMs: GRACE_MS,
            shutdownGraceMs: 1000,
            cleanupGraceMs: 1000,
            killWaitMs: 500,
            pollMs: 10,
            watchdogRestartMs: 1000,
          },
        }),
      ],
      overrides: [
        { provide: PROCESS_PORT, useValue: port },
        { provide: PROCESS_REGISTRY_PORT, useValue: registry },
        { provide: WATCHDOG_PORT, useValue: watchdogOf(port) },
        {
          provide: SHELL_ENVIRONMENT_PORT,
          useValue: new FakeShellEnvironmentAdapter(),
        },
      ],
    }));
    service = module.get(ProcessService);
    service.onApplicationBootstrap();
    await service.whenReady();
  }

  async function isRunning(pid: number): Promise<boolean> {
    const rows = await port.readTable();
    return rows.some((row) => row.pid === pid && !row.isZombie);
  }

  async function keepScanning(): Promise<void> {
    const { pid } = await service.start({
      owner: { kind: "session", id: "companion" },
      command: "/bin/sleep",
      args: ["3600"],
      cwd: directory,
      afterExit: "keep",
    });
    captured.push(pid);
  }

  async function runRootThatLeavesAChild(
    run: number,
    afterExit: "reap" | "keep",
  ): Promise<{ id: string; child: number }> {
    const file = join(directory, `child-${String(run)}`);
    const { id, pid, exited } = await service.start({
      owner: OWNER,
      command: "/bin/sh",
      args: ["-c", LEAVES_A_CHILD, file],
      cwd: directory,
      afterExit,
    });
    captured.push(pid);
    await exited;
    const child = Number(readFileSync(file, "utf8").trim());
    captured.push(child);
    return { id, child };
  }

  async function startStandIn({
    owner,
    afterExit,
    lifeMs,
  }: {
    owner: typeof OWNER | typeof OPENER;
    afterExit: "reap" | "keep";
    lifeMs: number;
  }): Promise<{
    id: string;
    pid: number;
    child: number;
    exited: Promise<unknown>;
  }> {
    const file = join(directory, `stand-in-${String(captured.length)}`);
    const { id, pid, exited } = await service.start({
      owner,
      command: process.execPath,
      args: ["-e", STAND_IN, file, String(lifeMs)],
      cwd: directory,
      afterExit,
    });
    captured.push(pid);
    const child = await vi.waitFor(
      () => {
        const read = Number(readFileSync(file, "utf8").trim());
        expect(read).toBeGreaterThan(0);
        return read;
      },
      { timeout: WAIT_LIMIT_MS, interval: 5 },
    );
    captured.push(child);
    return { id, pid, child, exited };
  }

  async function areRunning(pids: number[]): Promise<boolean[]> {
    return Promise.all(pids.map((pid) => isRunning(pid)));
  }

  async function trapsSet(file: string): Promise<void> {
    await vi.waitFor(
      () => {
        expect(readFileSync(file, "utf8")).toBe("ready\n");
      },
      { timeout: WAIT_LIMIT_MS, interval: 5 },
    );
  }

  async function nextScansOf(count: number): Promise<void> {
    vi.spyOn(port, "readTable");
    await nextScans(count);
  }

  async function nextScans(count: number): Promise<void> {
    const reads = vi.mocked(port.readTable);
    const seen = reads.mock.calls.length;
    await vi.waitFor(
      () => {
        expect(reads.mock.calls.length).toBeGreaterThanOrEqual(seen + count);
      },
      { timeout: WAIT_LIMIT_MS, interval: 2 },
    );
  }

  beforeEach(() => {
    hangupMs = HANGUP_MS;
    directory = realpathSync(
      mkdtempSync(join(tmpdir(), "verdikt-real-table-")),
    );
    captured = [];
  });

  afterEach(async () => {
    await service.stopAll();
    await module.close();
    vi.restoreAllMocks();
    captured.forEach(kill);
    rmSync(directory, { recursive: true, force: true });
  });

  it("reads through the table it claims to test", async () => {
    const ps = vi.spyOn(PsProcessTableClient.prototype, "read");
    const sysctl = vi.spyOn(SysctlProcessTableClient.prototype, "read");
    const procfs = vi.spyOn(ProcfsProcessTableClient.prototype, "read");
    await boot();

    await port.readTable();

    expect(ps.mock.calls.length > 0).toBe(table === "ps");
    expect(sysctl.mock.calls.length > 0).toBe(table === "sysctl");
    expect(procfs.mock.calls.length > 0).toBe(table === "procfs");
  });

  it(
    "kills the child of a root that exits at once, before exited resolves",
    { timeout: RUNS * WAIT_LIMIT_MS + 30_000 },
    async () => {
      await boot();
      await keepScanning();
      const lost: number[] = [];

      for (let run = 0; run < RUNS; run += 1) {
        const { child } = await runRootThatLeavesAChild(run, "reap");
        if (await isRunning(child)) {
          lost.push(run);
        }
        kill(child);
      }

      expect(`${String(lost.length)}/${String(RUNS)} lost`).toBe(
        `0/${String(RUNS)} lost`,
      );
    },
  );

  it(
    "keeps tracking the child of a kept root across scans, and kills it on reap",
    { timeout: RUNS * WAIT_LIMIT_MS + 30_000 },
    async () => {
      await boot();
      vi.spyOn(port, "readTable");
      await keepScanning();
      const lost: number[] = [];

      for (let run = 0; run < RUNS; run += 1) {
        const { id, child } = await runRootThatLeavesAChild(run, "keep");
        expect(await isRunning(child)).toBe(true);
        await nextScans(2);
        const outcome = await service.reap(id);
        if (outcome !== "killed" || (await isRunning(child))) {
          lost.push(run);
        }
        kill(child);
      }

      expect(`${String(lost.length)}/${String(RUNS)} lost`).toBe(
        `0/${String(RUNS)} lost`,
      );
    },
  );

  it("kills the child of a root gone before its start was read, across a second", async () => {
    await boot();
    const start = port.spawn.bind(port);
    const read = port.readTable.bind(port);
    vi.spyOn(port, "spawn").mockImplementation(async (input) => {
      await sleep(1000 - (Date.now() % 1000) - 100);
      return start(input);
    });
    vi.spyOn(port, "readTable").mockImplementationOnce(async () => {
      await sleep(1000 - (Date.now() % 1000) + 20);
      return read();
    });

    const { child } = await runRootThatLeavesAChild(0, "reap");

    expect(await isRunning(child)).toBe(false);
  });

  it("reads what a real command writes, then confirms it gone", async () => {
    const registry = new InMemoryProcessRegistryAdapter();
    await boot(registry);

    const output = await service.readOutput({
      owner: READER,
      command: "/bin/sh",
      args: ["-c", "echo ready"],
      cwd: directory,
      timeoutMs: 2000,
    });

    expect(output).toEqual({
      exit: { code: 0, signal: null, error: null },
      output: "ready\n",
    });
    expect(registry.state?.processes).toEqual([]);
  });

  it("kills a real command and the child it left once its time is out", async () => {
    await boot();
    const file = join(directory, "reader-child");

    const read = await service.readOutput({
      owner: READER,
      command: "/bin/sh",
      args: ["-c", `${LEAVES_A_CHILD}; echo started; wait`, file],
      cwd: directory,
      timeoutMs: 200,
    });
    const child = Number(readFileSync(file, "utf8").trim());
    captured.push(child);

    expect(read.output).toBe("started\n");
    expect(read.exit.code).toBeNull();
    expect(await isRunning(child)).toBe(false);
  });

  it("hands a started command its input, and kills it with the child it left once its time is out", async () => {
    await boot();
    const file = join(directory, "step-child");
    const pieces: string[] = [];

    const started = await service.start({
      owner: { kind: "flow-step", id: "run-1/1/0" },
      command: "/bin/sh",
      args: [
        "-c",
        `${LEAVES_A_CHILD}; read line; echo "got $line"; wait`,
        file,
      ],
      cwd: directory,
      input: "hello\n",
      timeoutMs: 300,
      onOutput: (piece) => pieces.push(new TextDecoder().decode(piece.bytes)),
    });
    const exit = await started.exited;
    const child = Number(readFileSync(file, "utf8").trim());
    captured.push(child);

    expect(pieces.join("")).toBe("got hello\n");
    expect(exit.code).toBeNull();
    expect(started.timedOut()).toBe(true);
    expect(await isRunning(child)).toBe(false);
  });

  it("keeps saying unconfirmed while a real process cannot be stopped", async () => {
    await boot();
    vi.spyOn(port, "signal").mockReturnValue("sent");
    const { id, pid } = await service.start({
      owner: OWNER,
      command: "/bin/sleep",
      args: ["30"],
      cwd: directory,
      afterExit: "keep",
    });
    captured.push(pid);

    const first = await service.reap(id, 20);
    const second = await service.reap(id, 20);

    expect([first, second]).toEqual(["unconfirmed", "unconfirmed"]);
    expect(await isRunning(pid)).toBe(true);
  });

  it("hangs up a session's process, which ends on its own before any SIGTERM", async () => {
    await boot();
    const file = join(directory, "hangup");
    const { id, pid } = await service.start({
      owner: OWNER,
      command: "/bin/sh",
      args: ["-c", OBEYS_HANGUP, file],
      cwd: directory,
      afterExit: "keep",
    });
    captured.push(pid);
    await trapsSet(file);
    await nextScansOf(2);

    const outcome = await service.reap(id);

    expect(outcome).toBe("killed");
    expect(readFileSync(file, "utf8")).toBe("ready\nhangup\n");
    expect(await isRunning(pid)).toBe(false);
  });

  it("kills a session's process that ignores the hang-up and SIGTERM", async () => {
    await boot();
    const file = join(directory, "deaf");
    const { id, pid } = await service.start({
      owner: OWNER,
      command: "/bin/sh",
      args: ["-c", IGNORES_HANGUP_AND_TERM, file],
      cwd: directory,
      afterExit: "keep",
    });
    captured.push(pid);
    await trapsSet(file);
    await nextScansOf(2);

    const started = performance.now();
    const outcome = await service.reap(id);

    expect(outcome).toBe("killed");
    expect(performance.now() - started).toBeGreaterThanOrEqual(
      HANGUP_MS + GRACE_MS,
    );
    expect(await isRunning(pid)).toBe(false);
  });

  it("lets the agent behind a wrapper save its state, then ends the wait for the orphan it left", async () => {
    hangupMs = 600_000;
    await boot();
    const file = join(directory, "wrapped");
    const orphanFile = join(directory, "wrapped-orphan");
    const { id, pid } = await service.start({
      owner: OWNER,
      command: "/bin/sh",
      args: [
        "-c",
        WRAPS_AN_AGENT_AND_LEAVES_AN_ORPHAN,
        file,
        orphanFile,
        SAVES_ON_HANGUP,
      ],
      cwd: directory,
      afterExit: "keep",
    });
    captured.push(pid);
    await trapsSet(file);
    const orphan = Number(readFileSync(orphanFile, "utf8").trim());
    captured.push(orphan);

    await expect(service.reap(id)).resolves.toBe("killed");

    expect(readFileSync(file, "utf8")).toBe("ready\nhangup\nsaved\n");
    expect(await isRunning(orphan)).toBe(false);
  });

  describe("a released tree", () => {
    it("lives through stopAll, while a session tree beside it is stopped", async () => {
      await boot();
      const witness = await startStandIn({
        owner: OWNER,
        afterExit: "keep",
        lifeMs: 0,
      });
      const released = await startStandIn({
        owner: OPENER,
        afterExit: "keep",
        lifeMs: 0,
      });

      service.release(released.id);
      await service.stopAll();

      expect(await areRunning([released.pid, released.child])).toEqual([
        true,
        true,
      ]);
      expect(await areRunning([witness.pid, witness.child])).toEqual([
        false,
        false,
      ]);
    });

    it("keeps its child when its root exits later, even when asked to reap after the exit", async () => {
      await boot();
      const witness = await startStandIn({
        owner: OWNER,
        afterExit: "reap",
        lifeMs: 500,
      });
      const released = await startStandIn({
        owner: OPENER,
        afterExit: "reap",
        lifeMs: 500,
      });

      service.release(released.id);
      await Promise.all([witness.exited, released.exited]);

      await vi.waitFor(
        async () => {
          expect(await isRunning(witness.child)).toBe(false);
        },
        { timeout: WAIT_LIMIT_MS },
      );
      expect(await isRunning(released.child)).toBe(true);
    });

    it("leaves the list the real watchdog stops when its link closes", async () => {
      let watchdog: InProcessWatchdog | null = null;
      await boot(new InMemoryProcessRegistryAdapter(), (real) => {
        watchdog = new InProcessWatchdog(real);
        return watchdog;
      });
      const witness = await startStandIn({
        owner: OWNER,
        afterExit: "keep",
        lifeMs: 0,
      });
      const released = await startStandIn({
        owner: OPENER,
        afterExit: "keep",
        lifeMs: 0,
      });
      await nextScansOf(2);

      service.release(released.id);
      const link = watchdog as unknown as InProcessWatchdog;
      link.closeLink();

      await expect(link.exited.promise).resolves.toBe(0);
      expect(link.logs).toContain("link closed: stopping 1 process trees");
      expect(await areRunning([witness.pid, witness.child])).toEqual([
        false,
        false,
      ]);
      expect(await areRunning([released.pid, released.child])).toEqual([
        true,
        true,
      ]);
    });

    it.runIf(table !== "ps")(
      "is not stopped by the next start after a crash, though it carries a stale marker",
      async () => {
        const path = join(directory, "processes.json");
        await boot(new FileProcessRegistryAdapter(path));
        const crashed = module;
        const witness = await startStandIn({
          owner: OWNER,
          afterExit: "keep",
          lifeMs: 0,
        });
        const released = await startStandIn({
          owner: OPENER,
          afterExit: "keep",
          lifeMs: 0,
        });
        service.release(released.id);
        const left = join(directory, "left.json");
        copyFileSync(path, left);

        try {
          await boot(new FileProcessRegistryAdapter(left));

          expect(await areRunning([witness.pid, witness.child])).toEqual([
            false,
            false,
          ]);
          expect(await areRunning([released.pid, released.child])).toEqual([
            true,
            true,
          ]);
        } finally {
          await crashed.close();
        }
      },
    );
  });

  it.runIf(table !== "ps")(
    "reaps by its marker a child that left its group and lost its parent, whoever took it in",
    async () => {
      await boot();
      const file = join(directory, "escapee");
      const { id, pid, exited } = await service.start({
        owner: OWNER,
        command: process.execPath,
        args: ["-e", LEAVES_AN_ESCAPEE, file],
        cwd: directory,
        afterExit: "keep",
      });
      captured.push(pid);
      await exited;
      const escapee = Number(readFileSync(file, "utf8").trim());
      captured.push(escapee);
      await vi.waitFor(async () => {
        const rows = await port.readTable();
        expect(rows.find((row) => row.pid === escapee)?.ppid).not.toBe(pid);
      });

      await service.reap(id);

      expect(await isRunning(escapee)).toBe(false);
    },
  );

  it.runIf(table !== "ps")(
    "kills at start what carries the marker of an intent left in the registry",
    async () => {
      const id = "11111111-2222-4333-8444-777777777777";
      const marked = spawn(
        process.execPath,
        ["-e", "setInterval(() => {}, 1000)"],
        {
          cwd: directory,
          detached: true,
          stdio: "ignore",
          env: { VERDIKT_PROCESS_ID: id },
        },
      );
      marked.unref();
      const pid = marked.pid ?? 0;
      captured.push(pid);
      const path = join(directory, "processes.json");
      writeFileSync(
        path,
        JSON.stringify({
          version: 1,
          bootTimeSeconds: Math.round(Date.now() / 1000 - uptime()),
          processes: [],
          intents: [{ id, owner: OWNER, cwd: directory }],
          suspects: [],
        }),
      );
      await vi.waitFor(async () => {
        expect(await isListed(pid)).toBe(true);
      });

      await boot(new FileProcessRegistryAdapter(path));

      expect(await isRunning(pid)).toBe(false);
      expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({
        processes: [],
        intents: [],
      });
    },
  );

  it("sets aside a registry it cannot read, and a boot then a stop leave the listed process alone", async () => {
    const live = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
    const pid = live.pid ?? 0;
    captured.push(pid);
    const path = join(directory, "processes.json");
    const future = JSON.stringify({
      version: 2,
      bootTimeSeconds: 1000,
      processes: [{ id: "future", tree: { root: { pid } } }],
      suspects: [],
    });
    writeFileSync(path, future);

    await boot(new FileProcessRegistryAdapter(path));
    await service.stopAll();

    expect(readFileSync(path, "utf8")).not.toBe(future);
    expect(readdirSync(directory)).toContain("processes.json.unreadable");
    expect(readFileSync(`${path}.unreadable`, "utf8")).toBe(future);
    expect(await isRunning(pid)).toBe(true);
  });
});
