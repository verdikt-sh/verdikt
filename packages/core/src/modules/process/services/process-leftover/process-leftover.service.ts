import { Inject, Injectable } from "@nestjs/common";
import type {
  ProcessIntent,
  ProcessRegistryState,
  RegisteredProcess,
  SuspectProcess,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import {
  type CleanupResult,
  ProcessCleanupService,
} from "@repo/core/modules/process/services/process-cleanup/process-cleanup.service";
import {
  type DEFAULT_PROCESS_TIMINGS,
  PROCESS_TIMINGS,
} from "@repo/core/modules/process/services/process-launch/process-launch.config";
import { ProcessLaunchService } from "@repo/core/modules/process/services/process-launch/process-launch.service";
import { ProcessReaperService } from "@repo/core/modules/process/services/process-reaper/process-reaper.service";

@Injectable()
export class ProcessLeftoverService {
  private kept: CleanupResult = {
    unconfirmed: [],
    intents: [],
    suspects: [],
  };

  public constructor(
    private readonly cleanup: ProcessCleanupService,
    private readonly launcher: ProcessLaunchService,
    private readonly reaper: ProcessReaperService,
    @Inject(PROCESS_TIMINGS)
    private readonly timings: typeof DEFAULT_PROCESS_TIMINGS,
  ) {}

  public get processes(): readonly RegisteredProcess[] {
    return this.kept.unconfirmed;
  }

  public get intents(): readonly ProcessIntent[] {
    return this.kept.intents;
  }

  public get suspects(): readonly SuspectProcess[] {
    return this.kept.suspects;
  }

  public get unfinished(): readonly (
    | RegisteredProcess
    | ProcessIntent
    | SuspectProcess
  )[] {
    return [...this.processes, ...this.intents, ...this.suspects];
  }

  public has(id: string): boolean {
    return this.processes.some((entry) => entry.id === id);
  }

  public add(entry: RegisteredProcess): void {
    this.kept.unconfirmed.push(entry);
  }

  public async clean(
    { processes, intents, suspects }: ProcessRegistryState,
    isStopping: () => boolean,
  ): Promise<boolean> {
    this.kept = { unconfirmed: processes, intents, suspects };
    const result = await this.cleanup.clean({
      processes,
      intents,
      suspects,
      reap: this.reaper.optionsOf(this.timings.cleanupGraceMs),
    });
    if (isStopping()) {
      return false;
    }
    this.kept = result;
    return true;
  }

  public async recheck(folders: readonly string[]): Promise<boolean> {
    const isIn = ({ cwd }: { cwd: string }): boolean =>
      this.launcher.isInside(cwd, folders);
    const processes = this.processes.filter(isIn);
    const intents = this.intents.filter(isIn);
    const suspects = this.suspects.filter(isIn);
    if (processes.length + intents.length + suspects.length === 0) {
      return false;
    }
    const still = await this.cleanup.clean({
      processes,
      intents,
      suspects,
      reap: this.reaper.optionsOf(this.timings.cleanupGraceMs),
    });
    this.kept = {
      unconfirmed: [
        ...this.processes.filter((entry) => !processes.includes(entry)),
        ...still.unconfirmed,
      ],
      intents: [
        ...this.intents.filter((entry) => !intents.includes(entry)),
        ...still.intents,
      ],
      suspects: [
        ...this.suspects.filter((entry) => !suspects.includes(entry)),
        ...still.suspects,
      ],
    };
    return true;
  }
}
