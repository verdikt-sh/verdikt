import {
  LAUNCHD_PID,
  type ProcessSignal,
  type SignalTarget,
} from "@repo/core/libs/process/process-tree";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { InMemoryProcessRegistryAdapter } from "@repo/core/modules/process/adapters/process-registry/in-memory-process-registry.adapter";
import type { ProcessOwner } from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { FakeProcessAdapter } from "@repo/core/modules/process/adapters/process/fake-process.adapter";
import { FakeWatchdogAdapter } from "@repo/core/modules/process/adapters/watchdog/fake-watchdog.adapter";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ProcessCleanupService } from "@repo/core/modules/process/services/process-cleanup/process-cleanup.service";
import { ProcessLaunchService } from "@repo/core/modules/process/services/process-launch/process-launch.service";
import type { AfterExit } from "@repo/core/modules/process/services/process-launch/process-launch.types";
import { ProcessLeftoverService } from "@repo/core/modules/process/services/process-leftover/process-leftover.service";
import { ProcessReaperService } from "@repo/core/modules/process/services/process-reaper/process-reaper.service";
import { ProcessScanService } from "@repo/core/modules/process/services/process-scan/process-scan.service";
import { ProcessWatchdogService } from "@repo/core/modules/process/services/process-watchdog/process-watchdog.service";
import type { ShellEnvironmentPort } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";
import { vi } from "vitest";

type Reaction = "obeys" | "stubborn" | "leaves a child";

type Action =
  | { kind: "start"; owner: ProcessOwner["kind"]; afterExit: AfterExit }
  | {
      kind: "fork";
      parent: number;
      isInOwnGroup: boolean;
      isMarked: boolean;
      reaction: Reaction;
    }
  | {
      kind: "exit";
      target: number;
      heardAfterMs: number;
      isReapedFirst: boolean;
    }
  | {
      kind: "reuse";
      target: number;
      isLeaderGone: boolean;
      isTableUnreadable: boolean;
    }
  | { kind: "wait"; ms: number; isTableUnreadable: boolean }
  | { kind: "reap"; target: number }
  | { kind: "release"; target: number };

interface History {
  actions: readonly Action[];
  end: "stop" | "crash";
}

interface Launch {
  id: string;
  root: number;
  owner: ProcessOwner;
  afterExit: AfterExit;
  isReleased: boolean;
  isOver: boolean;
  isRootHeard: boolean;
  isGroupHeld: boolean;
  recorded: Set<number>;
}

interface Host {
  service: ProcessService;
  registry: InMemoryProcessRegistryAdapter;
}

interface Violations {
  strangers: number[];
  released: number[];
  escaped: number[];
}

type Tamper = (port: FakeProcessAdapter) => void;

const LAWS: Law[] = [
  {
    id: "nothing-foreign-is-stopped",
    statement:
      "no signal reaches a program Verdikt did not start, not even one that took the pid of a process it did",
    authority:
      'ADR-0006: "cleaning up must never kill what is not ours"; process.service.spec.ts: "does not signal a pid that was reused"',
  },
  {
    id: "a-released-tree-is-the-users",
    statement:
      "no signal reaches a tree handed back, neither when its root exits, nor when the host stops, nor at the next start",
    authority:
      'ADR-0061: "From then on neither stopAll, nor the exit of its root, nor the watchdog, nor the next start touches it"',
  },
  {
    id: "no-proven-process-outlives-its-reap",
    statement:
      "once a tree is reaped, by its exit, its owner, the end of the host or the next start, none of its processes runs: neither one a scan recorded, nor one still in its group, nor an orphan carrying its marker",
    authority:
      'process GLOSSARY: "starts a process that is never left orphaned"; process.service.spec.ts: "kills what stayed in the group of a process that exited before any scan", "kills an escapee no scan saw, by its marker, on a normal reap", "leaves what a launch script left, until its owner is stopped"',
  },
  {
    id: "the-registry-forgets-what-is-gone",
    statement: "nothing stays on record once every tree is confirmed gone",
    authority:
      'process GLOSSARY "Reap": "keep it on record until it is confirmed gone"',
  },
];

const LIMITS =
  "Not proven, so not observed: a process without a readable marker that left its group and lost its parent before a scan (ADR-0006), a marked one under such a parent, one born in a group of its own while its tree is being reaped, and what a dead member left in its group while the table could not be read or just before the host died. A pid is reused a second or more after its process, and never while its group lives, as the kernel has it. Never generated: a zombie, a Linux subreaper that takes in an orphan in place of pid 1, and a process that dies some time after its signal.";

const TIMINGS = {
  scanMs: 50,
  hangupMs: 60,
  graceMs: 60,
  shutdownGraceMs: 60,
  cleanupGraceMs: 60,
  killWaitMs: 40,
  pollMs: 20,
  watchdogRestartMs: 50,
};
const REAPED_MS = 400;
const PID_REUSE_MS = 1100;
const CWD = "/work/tree";
const GONE = { code: 0, signal: null, error: null };

const NO_SHELL: ShellEnvironmentPort = {
  context: () => ({ launchEnv: { PATH: "/usr/bin" }, home: "/home/fake" }),
  read: () => Promise.reject(new Error("no shell is read")),
  runnable: () => Promise.resolve(false),
};

const index = fc.nat({ max: 7 });
const chance = fc.boolean();

const action: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("start" as const),
      owner: fc.constantFrom("session", "worktree", "open-in"),
      afterExit: fc.constantFrom("reap", "keep"),
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant("fork" as const),
      parent: index,
      isInOwnGroup: chance,
      isMarked: chance,
      reaction: fc.constantFrom("obeys", "stubborn", "leaves a child"),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("exit" as const),
      target: index,
      heardAfterMs: fc.constantFrom(0, 30),
      isReapedFirst: chance,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("reuse" as const),
      target: index,
      isLeaderGone: chance,
      isTableUnreadable: chance,
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("wait" as const),
      ms: fc.constantFrom(10, 120),
      isTableUnreadable: fc.oneof(
        { weight: 3, arbitrary: fc.constant(false) },
        { weight: 1, arbitrary: fc.constant(true) },
      ),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("reap" as const), target: index }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("release" as const),
      target: index,
    }),
  },
);

const histories: fc.Arbitrary<History> = fc.record({
  actions: fc.array(action, { minLength: 1, maxLength: 14 }),
  end: fc.constantFrom("stop", "crash"),
});

class Machine {
  public readonly port = new FakeProcessAdapter();
  public readonly launches: Launch[] = [];
  public readonly violations: Violations = {
    strangers: [],
    released: [],
    escaped: [],
  };
  public readonly entered = new Set<string>();
  private readonly launchOf = new Map<string, Launch>();
  private readonly reactions = new Map<string, Reaction>();
  private readonly marked = new Set<string>();
  private readonly dead: number[] = [];
  private nextPid = 7000;
  private host: Host;

  public constructor(tamper: Tamper) {
    this.port.signal = (target, signal) => this.signal(target, signal);
    tamper(this.port);
    this.host = this.boot(new InMemoryProcessRegistryAdapter());
  }

  public async start(
    kind: ProcessOwner["kind"],
    afterExit: AfterExit,
  ): Promise<void> {
    this.tick();
    const owner = { kind, id: String(this.launches.length) };
    const { id, pid } = await this.host.service.start({
      owner,
      command: "agent",
      args: [],
      cwd: CWD,
      afterExit,
    });
    const launch = {
      id,
      root: pid,
      owner,
      afterExit,
      isReleased: false,
      isOver: false,
      isRootHeard: false,
      isGroupHeld: true,
      recorded: new Set([pid]),
    };
    this.launches.push(launch);
    this.adopt(pid, launch);
    this.mark(pid, launch);
  }

  public fork(
    parent: number,
    {
      isInOwnGroup,
      isMarked,
      reaction,
    }: { isInOwnGroup: boolean; isMarked: boolean; reaction: Reaction },
  ): void {
    const row = this.port.rows.find((entry) => entry.pid === parent);
    const launch = this.ownerOf(parent);
    if (row === undefined || launch === null) return;
    const pid = this.freshPid();
    this.port.addRow({
      pid,
      ppid: parent,
      pgid: isInOwnGroup ? pid : row.pgid,
    });
    this.adopt(pid, launch);
    this.reactions.set(this.nameOf(pid), reaction);
    if (isMarked) this.mark(pid, launch);
  }

  public ours(): number[] {
    return this.port.rows
      .map((row) => row.pid)
      .filter((pid) => this.ownerOf(pid) !== null);
  }

  public async exit(
    pid: number,
    {
      heardAfterMs,
      isReapedFirst,
    }: { heardAfterMs: number; isReapedFirst: boolean },
  ): Promise<void> {
    const launch = this.ownerOf(pid);
    if (launch === null) return;
    this.die(pid);
    if (pid !== launch.root) return;
    this.entered.add("a root gone");
    const isTracked = !launch.isReleased && !launch.isOver;
    if (isTracked) {
      for (const member of this.groupOf(launch)) launch.recorded.add(member);
    }
    const due = this.provenOf(launch);
    if (heardAfterMs > 0) await this.advance(heardAfterMs);
    if (isTracked && isReapedFirst) {
      const reaping = this.host.service.reap(launch.id);
      await this.advance(heardAfterMs);
      launch.isRootHeard = true;
      this.port.exit(pid, GONE);
      await this.advance(REAPED_MS);
      await reaping;
      this.close(launch, due);
      this.entered.add("a reap before the exit is heard");
      return;
    }
    launch.isRootHeard = true;
    this.port.exit(pid, GONE);
    await vi.advanceTimersByTimeAsync(0);
    if (isTracked && launch.afterExit === "reap") {
      await this.advance(REAPED_MS);
      this.close(launch, due);
    }
  }

  public async reuse(
    target: number,
    {
      isLeaderGone,
      isTableUnreadable,
    }: { isLeaderGone: boolean; isTableUnreadable: boolean },
  ): Promise<void> {
    const free = this.dead.filter((pid) =>
      this.port.rows.every((row) => row.pid !== pid && row.pgid !== pid),
    );
    const pid = free[target % Math.max(1, free.length)];
    if (pid === undefined) return;
    await this.wait(PID_REUSE_MS, isTableUnreadable);
    this.tick();
    if (this.port.rows.some((row) => row.pid === pid || row.pgid === pid)) {
      return;
    }
    this.port.addRow({ pid });
    this.port.addRow({ pid: this.freshPid(), ppid: pid, pgid: pid });
    this.port.details.delete(pid);
    if (isLeaderGone) this.die(pid);
    this.entered.add("a pid reused");
  }

  public async wait(ms: number, isTableUnreadable: boolean): Promise<void> {
    this.port.tableFailure = isTableUnreadable ? "no table" : null;
    await this.advance(ms);
    this.port.tableFailure = null;
    if (isTableUnreadable) {
      this.missedScan();
    } else if (ms > TIMINGS.scanMs) {
      this.sawScan();
    }
  }

  public async reap(launch: Launch): Promise<void> {
    if (launch.isReleased || launch.isOver) return;
    const due = this.provenOf(launch);
    const reaping = this.host.service.reapOwner(launch.owner);
    await this.advance(REAPED_MS);
    await reaping;
    this.close(launch, due);
    this.entered.add("an owner stopped");
  }

  public release(launch: Launch): void {
    if (launch.owner.kind !== "open-in" || launch.isOver) return;
    if (this.host.service.release(launch.id)) {
      launch.isReleased = true;
      this.entered.add("a tree handed back");
    }
  }

  public async stop(): Promise<void> {
    const due = this.tracked().map((launch) => this.provenOf(launch));
    const stopping = this.host.service.stopAll();
    await this.advance(REAPED_MS);
    await stopping;
    this.tracked().forEach((launch, at) => {
      this.close(launch, due[at] ?? []);
    });
  }

  public async crash(): Promise<void> {
    this.entered.add("a host that died");
    const now = Date.now();
    vi.clearAllTimers();
    vi.setSystemTime(now);
    for (const launch of this.tracked()) {
      launch.isGroupHeld = this.holdsItsGroup(launch);
    }
    for (const row of this.port.rows) {
      if (row.ppid === this.port.selfPid()) row.ppid = LAUNCHD_PID;
    }
    await this.advance(PID_REUSE_MS);
    const due = this.tracked().map((launch) => this.provenOf(launch));
    this.host = this.boot(this.host.registry);
    await this.advance(REAPED_MS);
    this.tracked().forEach((launch, at) => {
      this.close(launch, due[at] ?? []);
    });
    await this.stop();
  }

  public onRecord(): string[] {
    const { state } = this.host.registry;
    return [...(state?.processes ?? []), ...(state?.intents ?? [])].map(
      ({ id }) => id,
    );
  }

  private boot(registry: InMemoryProcessRegistryAdapter): Host {
    const logger = new LoggingService(new FakeLoggerAdapter());
    const shell = new ShellEnvironmentService(
      NO_SHELL,
      new CoreConfigService({ VERDIKT_SHELL_ENV: "skip" }),
      logger,
    );
    const reaper = new ProcessReaperService(this.port, TIMINGS);
    const cleanup = new ProcessCleanupService(
      this.port,
      registry,
      reaper,
      logger,
    );
    const scanner = new ProcessScanService(this.port, cleanup, logger);
    const launcher = new ProcessLaunchService(
      this.port,
      scanner,
      shell,
      logger,
      TIMINGS,
    );
    const service = new ProcessService(
      this.port,
      registry,
      new ProcessWatchdogService(new FakeWatchdogAdapter(), logger),
      cleanup,
      launcher,
      new ProcessLeftoverService(cleanup, launcher, reaper, TIMINGS),
      reaper,
      scanner,
      shell,
      logger,
      TIMINGS,
    );
    service.onApplicationBootstrap();
    return { service, registry };
  }

  private tick(): void {
    this.port.now = Math.floor(Date.now() / 1000);
  }

  private freshPid(): number {
    this.tick();
    this.nextPid += 1;
    return this.nextPid;
  }

  private nameOf(pid: number): string {
    const row = this.port.rows.find((entry) => entry.pid === pid);
    return `${String(pid)}@${String(row?.startedAtSeconds)}`;
  }

  private adopt(pid: number, launch: Launch): void {
    this.launchOf.set(this.nameOf(pid), launch);
  }

  private mark(pid: number, { id }: Launch): void {
    this.marked.add(this.nameOf(pid));
    this.port.details.set(pid, { command: "child", cwd: CWD, marker: id });
  }

  private ownerOf(pid: number): Launch | null {
    return this.launchOf.get(this.nameOf(pid)) ?? null;
  }

  private tracked(): Launch[] {
    return this.launches.filter(
      (launch) => !launch.isReleased && !launch.isOver,
    );
  }

  private groupOf(launch: Launch): number[] {
    return this.port.rows
      .filter(
        (row) => row.pgid === launch.root && this.ownerOf(row.pid) === launch,
      )
      .map((row) => row.pid);
  }

  private record(launch: Launch, pids: readonly number[]): void {
    for (const pid of pids) launch.recorded.add(pid);
    for (const pid of this.reachOf(launch, launch.recorded)) {
      launch.recorded.add(pid);
    }
  }

  private sawScan(): void {
    for (const launch of this.tracked()) {
      if (launch.isGroupHeld) this.record(launch, this.groupOf(launch));
      this.record(launch, []);
      launch.isGroupHeld ||= this.holdsItsGroup(launch);
    }
  }

  private async advance(ms: number): Promise<void> {
    const forgotten = this.tracked().filter(
      (launch) =>
        this.ownerOf(launch.root) !== launch &&
        this.provenOf(launch).length === 0 &&
        !(launch.isGroupHeld && this.groupOf(launch).length > 0),
    );
    await vi.advanceTimersByTimeAsync(ms);
    for (const launch of forgotten) launch.isOver = true;
  }

  private holdsItsGroup(launch: Launch): boolean {
    return this.groupOf(launch).some((pid) => launch.recorded.has(pid));
  }

  private missedScan(): void {
    for (const launch of this.tracked()) {
      launch.isGroupHeld = this.ownerOf(launch.root) === launch;
    }
  }

  private reachOf(launch: Launch, from: ReadonlySet<number>): number[] {
    const family = this.port.rows.filter(
      (row) => this.ownerOf(row.pid) === launch,
    );
    const reached = new Set(
      family.map((row) => row.pid).filter((pid) => from.has(pid)),
    );
    const groups = new Set(
      family.filter((row) => reached.has(row.pid)).map((row) => row.pgid),
    );
    for (let round = 0; round <= family.length; round += 1) {
      for (const row of family) {
        if (groups.has(row.pgid) || reached.has(row.ppid)) {
          reached.add(row.pid);
        }
      }
    }
    return [...reached];
  }

  private provenOf(launch: Launch): number[] {
    const marked = this.port.rows
      .filter(
        (row) =>
          this.ownerOf(row.pid) === launch &&
          this.marked.has(this.nameOf(row.pid)) &&
          row.ppid === LAUNCHD_PID,
      )
      .map((row) => row.pid);
    return this.reachOf(launch, new Set([...launch.recorded, ...marked]));
  }

  private close(launch: Launch, due: readonly number[]): void {
    launch.isOver = true;
    const heirs = launch.isGroupHeld ? this.groupOf(launch) : [];
    this.violations.escaped.push(
      ...this.ours().filter((pid) => due.includes(pid) || heirs.includes(pid)),
    );
  }

  private signal(target: SignalTarget, signal: ProcessSignal): "sent" | "gone" {
    const hit = this.port.rows
      .filter((row) =>
        "pid" in target ? row.pid === target.pid : row.pgid === target.pgid,
      )
      .map((row) => row.pid);
    for (const pid of hit) {
      const launch = this.ownerOf(pid);
      if (launch === null) this.violations.strangers.push(pid);
      if (launch?.isReleased === true) this.violations.released.push(pid);
      const reaction = this.reactions.get(this.nameOf(pid)) ?? "obeys";
      if (signal !== "SIGKILL" && reaction === "stubborn") continue;
      if (signal !== "SIGKILL" && reaction === "leaves a child") {
        this.entered.add("a child left by a stopped process");
        this.fork(pid, {
          isInOwnGroup: false,
          isMarked: false,
          reaction: "obeys",
        });
      }
      this.die(pid);
      if (launch?.root === pid) {
        this.port.exit(pid, { code: null, signal, error: null });
      }
    }
    return hit.length === 0 ? "gone" : "sent";
  }

  private die(pid: number): void {
    this.port.remove(pid);
    this.dead.push(pid);
    for (const row of this.port.rows) {
      if (row.ppid === pid) row.ppid = LAUNCHD_PID;
    }
  }
}

function pick<T>(items: readonly T[], at: number): T | null {
  return items[at % Math.max(1, items.length)] ?? null;
}

const HANDLERS: Handlers<Action, Machine, Promise<void>> = {
  start: (machine, { owner, afterExit }) => machine.start(owner, afterExit),
  fork: (machine, { parent, ...child }) => {
    const pid = pick(machine.ours(), parent);
    if (pid !== null) machine.fork(pid, child);
    return Promise.resolve();
  },
  exit: async (machine, { target, ...exit }) => {
    const pid = pick(machine.ours(), target);
    if (pid !== null) await machine.exit(pid, exit);
  },
  reuse: (machine, { target, ...reuse }) => machine.reuse(target, reuse),
  wait: (machine, { ms, isTableUnreadable }) =>
    machine.wait(ms, isTableUnreadable),
  reap: async (machine, { target }) => {
    const launch = pick(machine.launches, target);
    if (launch !== null) await machine.reap(launch);
  },
  release: (machine, { target }) => {
    const launch = pick(machine.launches, target);
    if (launch !== null) machine.release(launch);
    return Promise.resolve();
  },
};

async function play(
  { actions, end }: History,
  tamper: Tamper,
): Promise<Machine> {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  try {
    const machine = new Machine(tamper);
    for (const step of actions) {
      await dispatch(HANDLERS, { subject: machine, action: step });
    }
    await (end === "crash" ? machine.crash() : machine.stop());
    return machine;
  } finally {
    vi.useRealTimers();
  }
}

function driverWith(tamper: Tamper): Driver<History> {
  return async (history, observe) => {
    const machine = await play(history, tamper);
    observe("strangers", machine.violations.strangers);
    observe("released", machine.violations.released);
    observe("escaped", machine.violations.escaped);
    observe("on record", machine.onRecord());
  };
}

const START: Action = { kind: "start", owner: "worktree", afterExit: "keep" };

function fork(isInOwnGroup: boolean, reaction: Reaction): Action {
  return { kind: "fork", parent: 0, isInOwnGroup, isMarked: true, reaction };
}

function exitOf(target: number, isReapedFirst: boolean): Action {
  return { kind: "exit", target, heardAfterMs: 0, isReapedFirst };
}

function statesOf({ actions, end }: History): string[] {
  const kinds = new Set(actions.map((step) => step.kind));
  return [
    end === "crash" ? "a host that died" : "a host that stopped",
    ...kinds,
  ];
}

const ORACLE: Oracle<History> = {
  name: "process lifecycle",
  owns: [
    "packages/core/src/modules/process/process.service.ts",
    "packages/core/src/modules/process/services/process-scan/process-scan.service.ts",
    "packages/core/src/modules/process/services/process-reaper/process-reaper.service.ts",
    "packages/core/src/modules/process/services/process-launch/process-launch.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    strangers: "nothing-foreign-is-stopped",
    released: "a-released-tree-is-the-users",
    escaped: "no-proven-process-outlives-its-reap",
    "on record": "the-registry-forgets-what-is-gone",
  },
  histories,
  constructed: {
    "a child left in the group as its parent obeys the stop": {
      actions: [START, fork(true, "leaves a child"), exitOf(0, false)],
      end: "stop",
    },
    "an escapee with its marker, whose launch script exits before any scan": {
      actions: [
        START,
        fork(true, "obeys"),
        exitOf(0, false),
        { kind: "wait", ms: 120, isTableUnreadable: false },
        { kind: "reap", target: 0 },
      ],
      end: "stop",
    },
    "a reap asked for before the exit of the root is heard": {
      actions: [START, fork(false, "stubborn"), exitOf(0, true)],
      end: "stop",
    },
    "the pid of a dead root reused while its tree lives": {
      actions: [
        START,
        fork(true, "stubborn"),
        { kind: "wait", ms: 120, isTableUnreadable: false },
        exitOf(0, false),
        {
          kind: "reuse",
          target: 0,
          isLeaderGone: true,
          isTableUnreadable: false,
        },
        { kind: "reap", target: 0 },
      ],
      end: "crash",
    },
    "the pid of a dead root taken by a program that still runs": {
      actions: [
        START,
        fork(true, "obeys"),
        { kind: "wait", ms: 120, isTableUnreadable: false },
        exitOf(0, false),
        {
          kind: "reuse",
          target: 0,
          isLeaderGone: false,
          isTableUnreadable: false,
        },
        { kind: "reap", target: 0 },
      ],
      end: "stop",
    },
    "the group of a dead root taken while the table cannot be read": {
      actions: [
        START,
        fork(false, "obeys"),
        { kind: "wait", ms: 120, isTableUnreadable: false },
        exitOf(0, false),
        exitOf(0, false),
        {
          kind: "reuse",
          target: 0,
          isLeaderGone: true,
          isTableUnreadable: true,
        },
        { kind: "reap", target: 0 },
      ],
      end: "stop",
    },
    "an open-in tree handed back before the host dies": {
      actions: [
        { kind: "start", owner: "open-in", afterExit: "keep" },
        fork(true, "obeys"),
        { kind: "release", target: 0 },
      ],
      end: "crash",
    },
  },
  model: () => [
    { checkpoint: "strangers", value: [] },
    { checkpoint: "released", value: [] },
    { checkpoint: "escaped", value: [] },
    { checkpoint: "on record", value: [] },
  ],
  driver: driverWith(() => {}),
  reach: {
    states: [
      "a host that died",
      "a host that stopped",
      "start",
      "fork",
      "exit",
      "reuse",
      "wait",
      "reap",
      "release",
    ],
    classify: statesOf,
  },
  calibrations: [
    {
      name: "that takes any start time for the recorded one",
      laws: ["nothing-foreign-is-stopped"],
      driver: driverWith((port) => {
        const readTable = port.readTable.bind(port);
        port.readTable = async () =>
          (await readTable()).map((row) => ({
            ...row,
            startedAtSeconds: 1_800_000_000,
          }));
      }),
    },
    {
      name: "that reads no marker",
      laws: ["no-proven-process-outlives-its-reap"],
      driver: driverWith((port) => {
        port.inspect = () => ({ command: null, cwd: null, marker: null });
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: 200 });

const REAPED: Action = { kind: "start", owner: "session", afterExit: "reap" };
const OPENED: Action = { kind: "start", owner: "open-in", afterExit: "keep" };

exhaustiveSuite<History, { first: Action; end: History["end"] }, Action>(
  ORACLE,
  {
    starts: {
      "a session, then a stop": { first: REAPED, end: "stop" },
      "a session, then a crash": { first: REAPED, end: "crash" },
      "a script, then a stop": { first: START, end: "stop" },
      "a script, then a crash": { first: START, end: "crash" },
      "an app opened, then a stop": { first: OPENED, end: "stop" },
      "an app opened, then a crash": { first: OPENED, end: "crash" },
    },
    actions: {
      "start another": START,
      "fork in the group": {
        kind: "fork",
        parent: 0,
        isInOwnGroup: false,
        isMarked: false,
        reaction: "obeys",
      },
      "fork a stubborn child": fork(false, "stubborn"),
      "fork out of the group": fork(true, "obeys"),
      "fork out of the group, unmarked": {
        kind: "fork",
        parent: 0,
        isInOwnGroup: true,
        isMarked: false,
        reaction: "obeys",
      },
      "fork one that leaves a child": fork(true, "leaves a child"),
      "fork from the second": {
        kind: "fork",
        parent: 1,
        isInOwnGroup: true,
        isMarked: false,
        reaction: "stubborn",
      },
      "the first exits": exitOf(0, false),
      "the first exits, heard late": {
        kind: "exit",
        target: 0,
        heardAfterMs: 30,
        isReapedFirst: false,
      },
      "the first exits, reaped before it is heard": exitOf(0, true),
      "the second exits": exitOf(1, false),
      "a dead pid is taken": {
        kind: "reuse",
        target: 0,
        isLeaderGone: false,
        isTableUnreadable: false,
      },
      "a dead group is taken": {
        kind: "reuse",
        target: 0,
        isLeaderGone: true,
        isTableUnreadable: false,
      },
      "a dead group is taken, unseen": {
        kind: "reuse",
        target: 0,
        isLeaderGone: true,
        isTableUnreadable: true,
      },
      "wait less than a scan": {
        kind: "wait",
        ms: 10,
        isTableUnreadable: false,
      },
      "wait for a scan": { kind: "wait", ms: 120, isTableUnreadable: false },
      "wait for a scan that fails": {
        kind: "wait",
        ms: 120,
        isTableUnreadable: true,
      },
      "stop the owner": { kind: "reap", target: 0 },
      "hand it back": { kind: "release", target: 0 },
    },
    history: ({ start: { first, end }, actions }) => ({
      actions: [first, ...actions],
      end,
    }),
    admissible: null,
    state: null,
  },
);
