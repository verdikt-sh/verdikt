import { Inject, Injectable } from "@nestjs/common";
import {
  CheckpointService,
  type RestartOutlook,
  type ReturnOutlook,
} from "@repo/core/modules/checkpoint/checkpoint.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowRunCodeService } from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowToolCheckService } from "@repo/core/modules/flow/services/flow-tool-check/flow-tool-check.service";
import { playedRunKeyOf } from "@repo/sdk/variant-path";

export interface PlayedRunInput {
  taskId: string;
  runId: string;
  beforeRestart: number | null;
}

export interface RestartedStep {
  runId: string;
  index: number;
}

export interface RestartCodeView extends RestartOutlook {
  after: string | null;
}

export interface CodeReturn {
  play: number;
  playedAs: number;
  isKept: boolean;
}

interface PlayedRunPlace {
  run: FlowRunAggregate;
  runKey: string;
  runs: readonly FlowRunAggregate[];
}

interface ReturnPlace {
  root: FlowRunAggregate;
  runKey: string;
  at: { runKey: string; seq: number };
}

const RUN_NOT_OVER =
  "A run of this task is not over: wait for its end or stop it first.";

@Injectable()
export class FlowRunReturnService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly checkpoints: CheckpointService,
    private readonly code: FlowRunCodeService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly toolChecks: FlowToolCheckService,
  ) {}

  public returnOf(
    run: FlowRunAggregate,
    stepId: string | null,
  ): CodeReturn | null {
    const play = run.steps.findLast(
      (step) => step.stepId === stepId && step.parentSeq === null,
    );
    return play === undefined
      ? null
      : {
          play: play.seq,
          playedAs: (run.steps.at(-1)?.seq ?? play.seq) + 1,
          isKept: play.isKept(),
        };
  }

  public async restartView({
    runId,
    index,
  }: RestartedStep): Promise<RestartCodeView | null> {
    const run = await this.runs.getById(runId);
    const stepId = run?.snapshot.steps[index]?.id ?? null;
    const back = run === null ? null : this.returnOf(run, stepId);
    if (run === null || back === null) {
      return null;
    }
    const place = await this.placeOf(run, back.play);
    if (place === null) {
      return null;
    }
    const { taskId } = run;
    const runs = await this.runs.ofTasks([taskId]);
    const [outlook, busy] = await Promise.all([
      this.checkpoints.restartOutlook({
        taskId,
        runKey: place.runKey,
        at: place.at,
        runs: this.code.keysOf(runs),
      }),
      this.code.busyReasonOf(taskId, {
        runs: runs.filter(({ id }) => id !== place.root.id),
      }),
    ]);
    return outlook === null
      ? null
      : {
          ...outlook,
          blocked: outlook.blocked ?? busy,
          after: this.stepBefore(run, back.play),
        };
  }

  public savedInItsCode(
    run: FlowRunAggregate,
    back: CodeReturn | null,
  ): Promise<void> {
    return this.code.savedWith(run.taskId, async () => {
      if (back !== null) {
        await this.goesBack(run, back);
      }
      await this.runs.save(run);
    });
  }

  public async workView(input: PlayedRunInput): Promise<ReturnOutlook | null> {
    const { taskId } = input;
    const place = await this.playedRun(input);
    if (place === null) {
      return null;
    }
    const { runKey, runs } = place;
    const [outlook, busy] = await Promise.all([
      this.checkpoints.workOutlook({ taskId, runKey }),
      this.code.busyReasonOf(taskId, { runs, reason: RUN_NOT_OVER }),
    ]);
    return outlook === null
      ? null
      : { ...outlook, blocked: outlook.blocked ?? busy };
  }

  public workFrom(input: PlayedRunInput): Promise<string | null> {
    const { taskId } = input;
    return this.queue.startsIn(taskId, async () => {
      const place = await this.playedRun(input);
      if (place === null) {
        return null;
      }
      const { run, runKey, runs } = place;
      const keys = this.code.keysOf(runs);
      const there = await this.checkpoints.runThere({ taskId, runs: keys });
      if (there === runKey) {
        return null;
      }
      await this.code.refuseWhileBusy(taskId, { runs, reason: RUN_NOT_OVER });
      const branch = await this.checkpoints.workOn({
        taskId,
        runKey,
        runs: keys,
      });
      this.notice.runChanged(run);
      return branch;
    });
  }

  private stepBefore(run: FlowRunAggregate, play: number): string | null {
    const { steps } = run.snapshot;
    const placeOf = (stepId: string | null) =>
      steps.findIndex(({ id }) => id === stepId);
    const target = run.stepAt(play)?.stepId ?? null;
    const earlier = run.steps.filter(
      ({ seq, parentSeq }) => seq < play && parentSeq === null,
    );
    const last = earlier.at(-1)?.stepId ?? null;
    const next = steps[placeOf(last)]?.route?.next ?? null;
    const goesThere =
      next !== null &&
      (next.kind === "jump" ? [next.to] : next.edges.map(({ to }) => to)).some(
        (to) => to.kind === "step" && to.id === target,
      );
    return goesThere
      ? last
      : (earlier.findLast(({ stepId }) => placeOf(stepId) < placeOf(target))
          ?.stepId ?? null);
  }

  private async goesBack(
    run: FlowRunAggregate,
    { play, playedAs, isKept }: CodeReturn,
  ): Promise<void> {
    const place = await this.placeOf(run, play);
    if (place === null) {
      return;
    }
    const { taskId } = run;
    const runs = await this.runs.ofTasks([taskId]);
    const { root, runKey, at } = place;
    const taken = await this.checkpoints.ofRun({ taskId, runKey: at.runKey });
    if (!taken.some(({ seq }) => seq === at.seq)) {
      return;
    }
    await this.code.refuseWhileBusy(taskId, {
      runs: runs.filter(({ id }) => id !== root.id),
    });
    await this.checkpoints.restart({
      taskId,
      runId: run.id,
      runKey,
      at,
      playedAs,
      runs: this.code.keysOf(runs),
    });
    if (isKept) {
      await this.toolChecks.codeCame(run);
    }
  }

  private async placeOf(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<ReturnPlace | null> {
    const plays = await this.code.returnablePlaysTo({ runId: run.id, seq });
    const own = plays.find((one) => one.run.id === run.id);
    const root = plays[0]?.run ?? null;
    const runKey = root?.key ?? null;
    return own === undefined || root === null || runKey === null
      ? null
      : {
          root,
          runKey,
          at: { runKey: this.code.placeKeyOf(run), seq },
        };
  }

  private async playedRun({
    taskId,
    runId,
    beforeRestart,
  }: PlayedRunInput): Promise<PlayedRunPlace | null> {
    const runs = await this.runs.ofTasks([taskId]);
    const run = runs.find(({ id }) => id === runId) ?? null;
    const key = run?.key ?? null;
    return run === null || key === null
      ? null
      : { run, runKey: playedRunKeyOf({ key, beforeRestart }), runs };
  }
}
