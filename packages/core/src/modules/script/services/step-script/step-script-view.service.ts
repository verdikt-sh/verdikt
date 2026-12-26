import { Inject, Injectable } from "@nestjs/common";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PortService } from "@repo/core/modules/port/port.service";
import {
  SCRIPT_DISK_PORT,
  type ScriptDiskPort,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import {
  STEP_SCRIPT_RUN_REPOSITORY,
  type StepScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/step-script-run/step-script-run.repository.port";
import type { StepScriptRunAggregate } from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";
import type {
  StepScriptRunResponseDto,
  StepScriptRunRowResponseDto,
} from "@repo/core/modules/script/mappers/step-script-run.response.dto";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface StepScriptInput {
  runId: string;
  seq: number;
  attempt: number | null;
}

export interface WatchStepScriptInput extends StepScriptInput {
  after: number;
}

export interface WatchStepScriptOptions {
  signal?: AbortSignal | undefined;
}

interface ScriptPlace {
  path: string | null;
  port: number | null;
}

const NO_PLACE: ScriptPlace = { path: null, port: null };

@Injectable()
export class StepScriptViewService {
  public constructor(
    @Inject(STEP_SCRIPT_RUN_REPOSITORY)
    private readonly runs: StepScriptRunRepositoryPort,
    @Inject(SCRIPT_DISK_PORT) private readonly disk: ScriptDiskPort,
    private readonly worktrees: WorktreeService,
    private readonly ports: PortService,
    private readonly watch: ScriptWatchService,
    private readonly flows: FlowService,
  ) {}

  public async view(
    input: StepScriptInput,
  ): Promise<StepScriptRunResponseDto | null> {
    const run = await this.runs.ofStep(input);
    return run === null ? null : this.viewOf(run, 0);
  }

  public async runsOf(runId: string): Promise<StepScriptRunRowResponseDto[]> {
    const runs = await this.runs.ofRun(runId);
    return runs.map((run) => ({
      seq: run.seq,
      attempt: run.attempt,
      ending: run.ending,
      exitCode: run.exitCode,
      startedAt: run.startedAt.toISOString(),
      endedAt: run.endedAt?.toISOString() ?? null,
    }));
  }

  public async *watchStep(
    { after, ...input }: WatchStepScriptInput,
    { signal }: WatchStepScriptOptions = {},
  ): AsyncGenerator<StepScriptRunResponseDto> {
    const left = leftOf(signal);
    let cursor = after;
    let shown: string | null = null;
    let missed = false;
    for (;;) {
      if (signal?.aborted === true) {
        return;
      }
      const saved = this.watch.anySaved();
      const run = await this.runs.ofStep(input);
      if (await this.awaitsNext(input, run)) {
        cursor = 0;
        await Promise.race([saved, left]);
        continue;
      }
      if (run === null) {
        return;
      }
      const changed = this.watch.changed(run.id);
      const live = this.watch.lines(run.id, cursor) !== null;
      const view = await this.viewOf(run, cursor);
      if (
        `${view.id} ${String(view.starting)}` !== shown ||
        view.log.lines.length > 0 ||
        !live
      ) {
        yield view;
      }
      shown = `${view.id} ${String(view.starting)}`;
      cursor = view.log.next;
      if (run.status !== "running" || (!live && missed)) {
        return;
      }
      missed = !live;
      if (live) {
        await changed;
      }
    }
  }

  private async awaitsNext(
    { runId, seq, attempt }: StepScriptInput,
    run: StepScriptRunAggregate | null,
  ): Promise<boolean> {
    return (
      attempt === null &&
      run?.status !== "running" &&
      (await this.flows.awaitsScript({
        runId,
        seq,
        begun: run?.attempt ?? null,
      }))
    );
  }

  private async placeOf(run: StepScriptRunAggregate): Promise<ScriptPlace> {
    const { runId, seq } = run;
    const played = await this.flows.placeOfStep({ runId, seq });
    if (played === null) {
      return NO_PLACE;
    }
    const { taskId } = played;
    const lane = await this.worktrees.laneAt({ taskId, runId, seq });
    if (lane !== null) {
      const range = await this.ports.findLane(lane.laneId);
      return { path: lane.path, port: range?.base ?? null };
    }
    if (run.status !== "running" && played.lane) {
      return NO_PLACE;
    }
    const [place, range] = await Promise.all([
      this.worktrees.placeOf(taskId),
      this.ports.find(taskId),
    ]);
    return { path: place?.path ?? null, port: range?.base ?? null };
  }

  private async viewOf(
    run: StepScriptRunAggregate,
    cursor: number,
  ): Promise<StepScriptRunResponseDto> {
    const { path, port } = await this.placeOf(run);
    const live = this.watch.lines(run.id, cursor);
    const log =
      live === null
        ? {
            lines: run.log.lines.filter((line) => line.n >= cursor),
            dropped: run.log.dropped,
            next: run.log.dropped + run.log.lines.length,
          }
        : { lines: live.lines, dropped: live.dropped, next: live.next };
    return {
      id: run.id,
      runId: run.runId,
      seq: run.seq,
      attempt: run.attempt,
      script: run.script,
      status: run.status,
      starting: live?.status === "starting",
      ending: run.ending,
      exitCode: run.exitCode,
      signal: run.signal,
      pathSeen: run.pathSeen,
      missingCommand: run.missingCommand,
      log,
      diff: run.diff,
      startedAt: run.startedAt.toISOString(),
      endedAt: run.endedAt?.toISOString() ?? null,
      worktree: path === null ? null : this.disk.shown(path),
      port,
    };
  }
}
