import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import {
  PROCESS_MARKER,
  type ProcessTree,
} from "@repo/core/libs/process/process-tree";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PROCESS_REGISTRY_PORT,
  type ProcessIntent,
  type ProcessOwner,
  type ProcessRegistryPort,
  type RegisteredProcess,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import {
  PROCESS_PORT,
  type ProcessPort,
} from "@repo/core/modules/process/adapters/process/process.port";
import { ProcessCleanupService } from "@repo/core/modules/process/services/process-cleanup/process-cleanup.service";
import {
  type DEFAULT_PROCESS_TIMINGS,
  OUTPUT_LIMIT_BYTES,
  PROCESS_TIMINGS,
} from "@repo/core/modules/process/services/process-launch/process-launch.config";
import { ProcessLaunchService } from "@repo/core/modules/process/services/process-launch/process-launch.service";
import type {
  AfterExit,
  Dialogue,
  DialogueInput,
  FolderClosure,
  Launched,
  ManagedProcess,
  OutputPiece,
  ProcessOutput,
  ProcessRecord,
  ProcessSnapshot,
  ReadOutputInput,
  RunInput,
  RunOutput,
  SpawnedProcess,
  Spawner,
  StartedProcess,
  StartProcessInput,
  StartThroughInput,
} from "@repo/core/modules/process/services/process-launch/process-launch.types";
import { ProcessLeftoverService } from "@repo/core/modules/process/services/process-leftover/process-leftover.service";
import {
  ProcessReaperService,
  type ReapOptions,
  type ReapOutcome,
} from "@repo/core/modules/process/services/process-reaper/process-reaper.service";
import { ProcessScanService } from "@repo/core/modules/process/services/process-scan/process-scan.service";
import { ProcessWatchdogService } from "@repo/core/modules/process/services/process-watchdog/process-watchdog.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export type {
  Dialogue,
  ManagedProcess,
  OutputPiece,
  ProcessOwner,
  ProcessSnapshot,
  ReapOutcome,
  RunInput,
  RunOutput,
  StartedProcess,
};

@Injectable()
export class ProcessService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly records = new Map<string, ProcessRecord>();
  private ready: Promise<void> = Promise.resolve();
  private stopping = false;
  private scanTimer: NodeJS.Timeout | null = null;
  private scanning = false;
  private readonly starting = new Set<Promise<ManagedProcess>>();
  private changes = Promise.withResolvers<void>();

  public constructor(
    @Inject(PROCESS_PORT) private readonly port: ProcessPort,
    @Inject(PROCESS_REGISTRY_PORT)
    private readonly registry: ProcessRegistryPort,
    private readonly watchdog: ProcessWatchdogService,
    private readonly cleanup: ProcessCleanupService,
    private readonly launcher: ProcessLaunchService,
    private readonly leftovers: ProcessLeftoverService,
    private readonly reaper: ProcessReaperService,
    private readonly scanner: ProcessScanService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly logger: LoggingService,
    @Inject(PROCESS_TIMINGS)
    private readonly timings: typeof DEFAULT_PROCESS_TIMINGS,
  ) {}

  public onApplicationBootstrap(): void {
    this.ready = this.prepare().catch((error: unknown) => {
      this.logger.error("process start-up cleanup failed", { err: error });
    });
  }

  public async beforeApplicationShutdown(): Promise<void> {
    await this.stopAll();
  }

  public whenReady(): Promise<void> {
    return this.ready;
  }

  public start(input: StartProcessInput): Promise<StartedProcess> {
    return this.track(this.startProcess(input));
  }

  public startThrough<T extends SpawnedProcess>(
    input: StartThroughInput,
    spawn: Spawner<T>,
  ): Promise<T & { id: string }> {
    return this.track(this.launch(input, spawn));
  }

  public async readOutput({
    command,
    args,
    ...launch
  }: ReadOutputInput): Promise<ProcessOutput> {
    const { exited, output } = await this.track(
      this.launch(launch, (env) =>
        this.port.spawnReading({
          command,
          args,
          cwd: launch.cwd,
          env,
          maxBytes: OUTPUT_LIMIT_BYTES,
        }),
      ),
    );
    const exit = await exited;
    return { exit, output: await output };
  }

  public openDialogue({
    command,
    args,
    onOutput,
    ...launch
  }: DialogueInput): Promise<Dialogue> {
    return this.track(
      this.launch(launch, (env) =>
        this.port.spawnDialogue({
          command,
          args,
          cwd: launch.cwd,
          env,
          onOutput,
        }),
      ),
    );
  }

  public async run({
    command,
    args,
    env,
    maxBytes,
    onStderr,
    ...launch
  }: RunInput): Promise<RunOutput> {
    const started = await this.track(
      this.launch(launch, (_agentEnvironment, id) =>
        this.port.spawnCapturing({
          command,
          args,
          cwd: launch.cwd,
          env: { ...env, [PROCESS_MARKER]: id },
          maxBytes,
          ...(launch.input === undefined ? {} : { input: launch.input }),
          ...(onStderr === undefined ? {} : { onStderr }),
        }),
      ),
    );
    const stop = (): void => void this.reap(started.id);
    launch.signal?.addEventListener("abort", stop, { once: true });
    try {
      const exit = await started.exited;
      return { exit, ...(await started.output), timedOut: started.timedOut() };
    } finally {
      launch.signal?.removeEventListener("abort", stop);
    }
  }

  public release(id: string): boolean {
    const record = this.records.get(id);
    if (record === undefined || !this.launcher.release(record)) {
      return false;
    }
    this.records.delete(id);
    this.sync();
    return true;
  }

  public reap(
    id: string,
    graceMs = this.timings.graceMs,
  ): Promise<ReapOutcome> {
    return this.reapWith(id, { graceMs, stopping: false });
  }

  public async reapOwner(owner: ProcessOwner): Promise<ReapOutcome[]> {
    return Promise.all(
      [...this.records.values()]
        .filter((record) => this.launcher.owns(record, owner))
        .map((record) => this.reap(record.id)),
    );
  }

  public isOwnerLive(owner: ProcessOwner): boolean {
    return (
      this.launcher.isIntended(owner) ||
      [...this.records.values()].some((record) =>
        this.launcher.owns(record, owner),
      )
    );
  }

  public async closeFolders(closure: FolderClosure): Promise<boolean> {
    this.launcher.close(closure);
    if (await this.leftovers.recheck(closure.folders)) {
      this.sync();
    }
    const started = [...this.records.values(), ...this.leftovers.unfinished];
    return !this.launcher.isHeld(closure, started);
  }

  public openFolders(folders: readonly string[]): void {
    this.launcher.open(folders);
  }

  public snapshot(): Promise<ProcessSnapshot> {
    return this.scanner.snapshot(this.records.values());
  }

  public peerOf(socketFd: number): Promise<number | null> {
    return this.port.peerOf(socketFd);
  }

  public changed(): Promise<void> {
    return this.changes.promise;
  }

  public async stopAll(): Promise<void> {
    this.stopping = true;
    const shellStopped = this.shellEnvironment.stop();
    clearInterval(this.scanTimer ?? undefined);
    this.scanTimer = null;
    this.watchdog.stop();
    await Promise.allSettled(this.starting);
    const budget = Promise.withResolvers<void>();
    const timer = setTimeout(
      budget.resolve,
      this.timings.shutdownGraceMs + this.timings.killWaitMs,
    );
    timer.unref();
    await Promise.race([
      budget.promise,
      Promise.all([
        shellStopped,
        ...[...this.records.keys()].map((id) =>
          this.reapWith(id, {
            graceMs: this.timings.shutdownGraceMs,
            stopping: true,
          }),
        ),
      ]),
    ]);
    clearTimeout(timer);
    this.persist();
  }

  private track<T extends ManagedProcess>(starting: Promise<T>): Promise<T> {
    this.starting.add(starting);
    return starting.finally(() => {
      this.starting.delete(starting);
    });
  }

  private async startProcess({
    command,
    args,
    onOutput,
    input,
    ...launch
  }: StartProcessInput): Promise<StartedProcess> {
    let environment: Record<string, string> = {};
    const { id, pid, exited, timedOut } = await this.launch(launch, (env) => {
      environment = env;
      const spawn = { command, args, cwd: launch.cwd, env, input };
      return onOutput === undefined
        ? this.port.spawn(spawn)
        : this.port.spawnFollowing({ ...spawn, onOutput });
    });
    return { id, pid, exited, environment, timedOut };
  }

  private async launch<T extends SpawnedProcess>(
    input: StartThroughInput,
    spawn: Spawner<T>,
  ): Promise<Launched<T>> {
    await this.ready;
    await this.shellEnvironment.whenUsable();
    await this.launcher.refuseInvalidCwd(input.cwd);
    await input.beforeSpawn?.();
    if (this.stopping) {
      throw new Error("the process module is stopping");
    }
    if (input.signal?.aborted === true) {
      throw new Error("the caller stopped waiting");
    }
    this.watchdog.ensureRunning({
      trees: () => this.trees(),
      restartMs: this.timings.watchdogRestartMs,
    });
    const intent = this.writeIntent(input);
    const { id } = intent;
    const { env, beforeStop = null, runsInPty = false } = input;
    const { spawned, record } = await this.launcher
      .spawnMarked(intent, { spawn, env, beforeStop, runsInPty })
      .catch((error: unknown) => {
        this.persist();
        throw error;
      });
    this.launcher.promote(id);
    this.records.set(id, record);
    this.sync();
    this.startScanning();
    if (input.timeoutMs !== undefined) {
      this.launcher.startTimeout(record, {
        timeoutMs: input.timeoutMs,
        onTimeout: () => void this.reap(id),
      });
    }
    const afterExit = input.afterExit ?? "reap";
    const exited = spawned.exited.then(async (exit) => {
      await this.handleExit(record, afterExit);
      return exit;
    });
    return { ...spawned, id, exited, timedOut: () => record.timedOut };
  }

  private async prepare(): Promise<void> {
    const previous = this.cleanup.previousRegistry();
    if (previous === null) {
      return;
    }
    if (await this.leftovers.clean(previous, () => this.stopping)) {
      this.persist();
    }
  }

  private async handleExit(
    record: ProcessRecord,
    afterExit: AfterExit,
  ): Promise<void> {
    record.rootExited = true;
    this.launcher.stopTimeout(record);
    if (await this.scanner.adoptExitedGroup(record)) {
      this.sync();
    }
    this.scanner.markAdopted(record);
    if (afterExit === "reap") {
      await this.reap(record.id);
    }
  }

  private reapWith(
    id: string,
    { graceMs, stopping }: { graceMs: number; stopping: boolean },
  ): Promise<ReapOutcome> {
    const record = this.records.get(id);
    if (record === undefined) {
      return Promise.resolve(this.leftovers.has(id) ? "unconfirmed" : "dead");
    }
    record.reaping ??= this.reapRecord(
      record,
      this.reaper.optionsFor(record, { graceMs, stopping }),
    );
    return record.reaping;
  }

  private async reapRecord(
    record: ProcessRecord,
    options: ReapOptions,
  ): Promise<ReapOutcome> {
    if (!record.rootExited) {
      await this.launcher.tellStop(record);
    }
    const { outcome, tree } = await this.cleanup.reapWithEscapees(
      record,
      options,
    );
    this.launcher.stopTimeout(record);
    this.records.delete(record.id);
    if (outcome === "unconfirmed") {
      this.leftovers.add({
        id: record.id,
        owner: record.owner,
        cwd: record.cwd,
        tree,
      });
      this.logger.warn("process could not be confirmed gone", {
        id: record.id,
        pid: tree.root.pid,
      });
    }
    this.sync();
    return outcome;
  }

  private startScanning(): void {
    if (this.scanTimer !== null || this.stopping) {
      return;
    }
    this.scanTimer = setInterval(() => {
      void this.scan();
    }, this.timings.scanMs);
    this.scanTimer.unref();
  }

  private async scan(): Promise<void> {
    if (this.scanning || this.records.size === 0) {
      return;
    }
    this.scanning = true;
    try {
      const { gone, changed } = await this.scanner.scan(() =>
        this.records.values(),
      );
      for (const id of gone) {
        this.records.delete(id);
      }
      if (changed) {
        this.sync();
      }
    } finally {
      this.scanning = false;
    }
  }

  private sync(): void {
    this.persist();
    this.watchdog.send(this.trees());
    this.changes.resolve();
    this.changes = Promise.withResolvers<void>();
  }

  private held(): RegisteredProcess[] {
    return [...this.records.values(), ...this.leftovers.processes];
  }

  private trees(): ProcessTree[] {
    return this.held().map(({ tree }) => tree);
  }

  private writeIntent(input: StartThroughInput): ProcessIntent {
    const intent = this.launcher.intend(input);
    try {
      this.write();
    } catch (error) {
      this.launcher.withdraw(intent.id);
      throw new Error(
        "the process registry cannot be written, nothing started",
        { cause: error },
      );
    }
    return intent;
  }

  private persist(): void {
    try {
      this.write();
    } catch (error) {
      this.logger.error("process registry could not be written", {
        err: error,
      });
    }
  }

  private write(): void {
    this.registry.write({
      bootTimeSeconds: this.port.bootTimeSeconds(),
      processes: this.held().map((held) => this.launcher.registered(held)),
      intents: [...this.leftovers.intents, ...this.launcher.pending()],
      suspects: [...this.leftovers.suspects],
    });
  }
}
