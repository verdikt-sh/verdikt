import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowToolStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-tool-step-started.event";
import { FlowService, LANE_GONE } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  failedStep,
  STOPPED_STEP,
  type ToolStepEnd,
  ToolStepEndDomainService,
} from "@repo/core/modules/script/domain/services/tool-step-end/tool-step-end.domain-service";
import { LanePlaceService } from "@repo/core/modules/script/services/lane-place/lane-place.service";
import { StepPlaceService } from "@repo/core/modules/script/services/step-place/step-place.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { ToolNotFoundException } from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import {
  type ToolCallDetailResponseDto,
  ToolService,
} from "@repo/core/modules/tool/tool.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import type { WorktreePlace } from "@repo/core/modules/worktree/worktree.service";

type ToolStepEvent =
  | FlowToolStepStartedEvent
  | FlowBudgetReachedEvent
  | TaskStateChangedEvent;

type StepStart = FlowToolStepStartedEvent["props"];

interface LiveToolStep {
  key: string;
  taskId: string;
  isStopped: boolean;
  isOverBudget: boolean;
}

const WORKTREE_FAILED =
  "The worktree of this task could not be created, so the tool did not run.";
const END_LOST = "The end of this step's tool could not be handled.";
const NOTHING_RAN = "The tool of this step did not run.";

function playsOf({ runId, seq }: { runId: string; seq: number }): string {
  return `${runId}/${String(seq)}/`;
}

@EventsHandler(
  FlowToolStepStartedEvent,
  FlowBudgetReachedEvent,
  TaskStateChangedEvent,
)
@Injectable()
export class ToolStepService
  implements IEventHandler<ToolStepEvent>, OnModuleDestroy
{
  private readonly live = new Map<string, LiveToolStep>();
  private readonly logger: LoggerPort;
  private readonly callIds = new Map<string, string>();
  private quitting = false;

  public constructor(
    private readonly flows: FlowService,
    private readonly tools: ToolService,
    private readonly places: StepPlaceService,
    private readonly lanes: LanePlaceService,
    private readonly ends: ToolStepEndDomainService,
    private readonly variants: VariantService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public onModuleDestroy(): void {
    this.quitting = true;
  }

  public async handle(event: ToolStepEvent): Promise<void> {
    if (event instanceof FlowToolStepStartedEvent) {
      await this.started(event.props);
      return;
    }
    if (event instanceof FlowBudgetReachedEvent) {
      const plays = this.livePlaysOf(event.props);
      for (const play of plays) {
        play.isOverBudget = true;
      }
      await this.stop(plays);
      return;
    }
    if (event.state === "off") {
      const { taskId } = event;
      await this.stop(
        [...this.live.values()].filter((play) => play.taskId === taskId),
      );
    }
  }

  public stopRun(runId: string): Promise<boolean> {
    this.leave(
      [...this.live.values()].filter(({ key }) => key.startsWith(`${runId}/`)),
    );
    return this.tools.stopAllOf({ kind: "run", id: runId });
  }

  private livePlaysOf(step: { runId: string; seq: number }): LiveToolStep[] {
    const plays = playsOf(step);
    return [...this.live.values()].filter(({ key }) => key.startsWith(plays));
  }

  private leave(plays: readonly LiveToolStep[]): void {
    for (const play of plays) {
      play.isStopped = true;
      this.places.leave(play.key);
    }
  }

  private async stop(plays: readonly LiveToolStep[]): Promise<void> {
    this.leave(plays);
    await Promise.all(
      plays.map(async ({ key }) => {
        const callId = this.callIds.get(key) ?? null;
        if (callId !== null) {
          await this.tools.stop(callId);
        }
      }),
    );
  }

  private isQuitting(): boolean {
    return this.quitting || this.flows.isQuitting();
  }

  private async started(step: StepStart): Promise<void> {
    const key = `${playsOf(step)}${String(step.attempt)}`;
    if (this.isQuitting() || this.live.has(key)) {
      return;
    }
    const earlier = this.livePlaysOf(step);
    const play: LiveToolStep = {
      key,
      taskId: step.taskId,
      isStopped: false,
      isOverBudget: false,
    };
    this.live.set(key, play);
    let end: ToolStepEnd;
    try {
      await this.stop(earlier);
      end = await this.played(step, play);
    } catch (error) {
      end = this.brokenBy(error, step);
    } finally {
      this.live.delete(key);
      this.callIds.delete(key);
    }
    if (this.isQuitting()) {
      return;
    }
    await this.ended(
      step,
      end.status === "success" ? end : (this.cutShort(play) ?? end),
    );
  }

  private cutShort({
    isOverBudget,
    isStopped,
  }: LiveToolStep): ToolStepEnd | null {
    if (isOverBudget) {
      return failedStep(null);
    }
    return isStopped ? STOPPED_STEP : null;
  }

  private brokenBy(error: unknown, step: StepStart): ToolStepEnd {
    if (error instanceof ToolNotFoundException) {
      return failedStep(`${step.tool.name} does not exist.`);
    }
    this.logger.error("the tool of a step could not run", {
      runId: step.runId,
      seq: step.seq,
      err: error,
    });
    return failedStep(this.lanes.failureOf(error, step));
  }

  private async played(
    step: StepStart,
    play: LiveToolStep,
  ): Promise<ToolStepEnd> {
    const after = await this.places.placeAfterLaunch(play.key, step.taskId);
    if (after.kind === "worktree-failed") {
      return failedStep(WORKTREE_FAILED);
    }
    if (after.kind === "off") {
      return STOPPED_STEP;
    }
    await this.flows.codeKept(step);
    const place = await this.lanes.placeFor(step, after.place);
    if (place === null) {
      return failedStep(LANE_GONE);
    }
    const trust = await this.flows.stepToolRulesOf(step.runId, step.tool.name);
    if (play.isStopped || this.isQuitting()) {
      return STOPPED_STEP;
    }
    const started = await this.tools.run({
      repoId: place.repoId,
      name: step.tool.name,
      worktree: place.path,
      given: this.ends.givenTo(step.given),
      givenShown: this.ends.givenTo(step.shown),
      env: this.environmentOf(step, place),
      shown: null,
      trusts: false,
      caller: {
        kind: "flow",
        taskId: step.taskId,
        runId: step.runId,
        stepSeq: step.seq,
        attempt: step.attempt,
        flow: step.flow,
      },
      rules: { ...trust, stepConfirms: step.confirm },
    });
    if (started.kind === "changed") {
      return failedStep(NOTHING_RAN);
    }
    this.callIds.set(play.key, started.callId);
    if (this.cutShort(play) !== null) {
      await this.tools.stop(started.callId);
    }
    const call = await this.over(started.callId);
    return call === null
      ? failedStep(NOTHING_RAN)
      : this.ends.endOf(call, step.declared);
  }

  private environmentOf(
    { taskId, variant }: StepStart,
    { path }: WorktreePlace,
  ): Record<string, string> {
    return variant === null
      ? {}
      : {
          VERDIKT_ARTIFACTS_DIR: this.variants.artifactsFolderOf({
            worktree: path,
            taskId,
            place: variant,
          }),
        };
  }

  private async over(
    callId: string,
  ): Promise<ToolCallDetailResponseDto | null> {
    let last: ToolCallDetailResponseDto | null = null;
    for await (const { call } of this.tools.followCall(
      { callId, after: 0 },
      {},
    )) {
      last = call ?? last;
    }
    return last;
  }

  private async ended(
    { runId, seq, attempt }: StepStart,
    end: ToolStepEnd,
  ): Promise<void> {
    await this.flows
      .scriptStepEnded({ runId, seq, attempt, ...end })
      .catch((error: unknown) =>
        this.flows.stepFailed({ runId, seq, reason: END_LOST, err: error }),
      );
  }
}
