import { randomUUID } from "node:crypto";
import { isAbsolute, sep } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { PROCESS_MARKER } from "@repo/core/libs/process/process-tree";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type {
  ProcessIntent,
  ProcessOwner,
  RegisteredProcess,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import {
  PROCESS_PORT,
  ProcessCwdInvalidException,
  type ProcessPort,
} from "@repo/core/modules/process/adapters/process/process.port";
import {
  type DEFAULT_PROCESS_TIMINGS,
  PROCESS_TIMINGS,
} from "@repo/core/modules/process/services/process-launch/process-launch.config";
import type {
  FolderClosure,
  ProcessRecord,
  SpawnedProcess,
  Spawner,
  StartThroughInput,
} from "@repo/core/modules/process/services/process-launch/process-launch.types";
import { ProcessScanService } from "@repo/core/modules/process/services/process-scan/process-scan.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface MarkedProcess<T extends SpawnedProcess> {
  spawned: T;
  record: ProcessRecord;
}

@Injectable()
export class ProcessLaunchService {
  private readonly intents = new Map<string, ProcessIntent>();
  private readonly closed = new Map<string, FolderClosure["apart"]>();

  public constructor(
    @Inject(PROCESS_PORT) private readonly port: ProcessPort,
    private readonly scanner: ProcessScanService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly logger: LoggingService,
    @Inject(PROCESS_TIMINGS)
    private readonly timings: typeof DEFAULT_PROCESS_TIMINGS,
  ) {}

  public async refuseInvalidCwd(cwd: string): Promise<void> {
    if (!isAbsolute(cwd) || !(await this.port.isDirectory(cwd))) {
      throw new ProcessCwdInvalidException(
        "a process starts only in an absolute directory that exists",
        { metadata: { cwd } },
      );
    }
  }

  public intend({ owner, cwd }: StartThroughInput): ProcessIntent {
    for (const [folder, apart] of this.closed) {
      if (this.isInside(cwd, [folder]) && !apart.includes(owner.kind)) {
        throw new ProcessCwdInvalidException(
          "a process cannot start in a folder that is being removed",
          { metadata: { cwd } },
        );
      }
    }
    const intent = { id: randomUUID(), owner, cwd };
    this.intents.set(intent.id, intent);
    return intent;
  }

  public withdraw(id: string): void {
    this.intents.delete(id);
  }

  public promote(id: string): void {
    this.intents.delete(id);
  }

  public pending(): ProcessIntent[] {
    return [...this.intents.values()];
  }

  public isIntended(owner: ProcessOwner): boolean {
    return this.pending().some((intent) => this.owns(intent, owner));
  }

  public registered({
    id,
    owner,
    cwd,
    tree,
  }: RegisteredProcess): RegisteredProcess {
    return { id, owner, cwd, tree };
  }

  public close({ folders, apart }: FolderClosure): void {
    for (const folder of folders) {
      this.closed.set(folder, apart);
    }
  }

  public open(folders: readonly string[]): void {
    for (const folder of folders) {
      this.closed.delete(folder);
    }
  }

  public isHeld(
    { folders, apart }: FolderClosure,
    started: readonly { cwd: string; owner?: ProcessOwner }[],
  ): boolean {
    return [...started, ...this.pending()].some(
      ({ cwd, owner }) =>
        this.isInside(cwd, folders) &&
        (owner === undefined || !apart.includes(owner.kind)),
    );
  }

  public isInside(cwd: string, folders: readonly string[]): boolean {
    return folders.some(
      (folder) => cwd === folder || cwd.startsWith(`${folder}${sep}`),
    );
  }

  public owns(
    { owner }: { owner: ProcessOwner },
    { kind, id }: ProcessOwner,
  ): boolean {
    return owner.kind === kind && owner.id === id;
  }

  public release(record: ProcessRecord): boolean {
    if (record.owner.kind !== "open-in") {
      throw new ArgumentInvalidException(
        "only an open-in process can be released",
      );
    }
    if (record.reaping !== null) {
      return false;
    }
    this.stopTimeout(record);
    return true;
  }

  public async tellStop({ id, beforeStop }: ProcessRecord): Promise<void> {
    try {
      await beforeStop?.();
    } catch (error) {
      this.logger.warn("a process is stopped without its last screen", {
        id,
        err: error,
      });
    }
  }

  public startTimeout(
    record: ProcessRecord,
    { timeoutMs, onTimeout }: { timeoutMs: number; onTimeout: () => void },
  ): void {
    record.timeout = setTimeout(() => {
      record.timedOut = true;
      onTimeout();
    }, timeoutMs);
    record.timeout.unref();
  }

  public stopTimeout(record: ProcessRecord): void {
    if (record.timeout !== null) {
      clearTimeout(record.timeout);
      record.timeout = null;
    }
  }

  public async spawnMarked<T extends SpawnedProcess>(
    intent: ProcessIntent,
    {
      spawn,
      env,
      beforeStop,
      runsInPty,
    }: {
      spawn: Spawner<T>;
      env: StartThroughInput["env"];
      beforeStop: ProcessRecord["beforeStop"];
      runsInPty: boolean;
    },
  ): Promise<MarkedProcess<T>> {
    const spawnedAt = Math.floor(Date.now() / 1000);
    const spawned = await spawn(
      this.shellEnvironment.agentEnvironment({
        ...env,
        [PROCESS_MARKER]: intent.id,
      }),
      intent.id,
    ).catch((error: unknown) => {
      this.withdraw(intent.id);
      throw error;
    });
    const startedAtSeconds = await this.scanner.readStart({
      pid: spawned.pid,
      spawnedAt,
      pollMs: this.timings.pollMs,
    });
    if (startedAtSeconds === null) {
      const outcome = this.port.signal({ pgid: spawned.pid }, "SIGKILL");
      if (outcome !== "denied") {
        this.withdraw(intent.id);
      }
      throw new Error("the process table cannot be read, process stopped");
    }
    return {
      spawned,
      record: {
        ...intent,
        tree: { root: { pid: spawned.pid, startedAtSeconds }, members: [] },
        groups: [spawned.pid],
        rootExited: false,
        beforeStop,
        runsInPty,
        reaping: null,
        timeout: null,
        timedOut: false,
        adoptedAt: null,
      },
    };
  }
}
