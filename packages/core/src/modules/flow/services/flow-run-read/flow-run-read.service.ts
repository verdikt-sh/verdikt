import { Inject, Injectable } from "@nestjs/common";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  OVER_RUN_STATUSES,
  type RunStatus,
  type StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import {
  type ChildRunStart,
  SubFlowDomainService,
} from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { suspensionQuestionOf } from "@repo/core/modules/flow/mappers/suspension-question.mapper";
import { FlowHeldStepViewService } from "@repo/core/modules/flow/services/flow-held-step-view/flow-held-step-view.service";
import { FlowRunLaneViewService } from "@repo/core/modules/flow/services/flow-run-lane-view/flow-run-lane-view.service";
import { FlowRunViewService } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.service";
import type {
  AwaitsScriptInput,
  FlowCostStep,
  FlowRunStepRead,
  FlowRunView,
  FlowStepOf,
  OpenAskView,
  OutputRefresher,
  PlayedStep,
  RunningStep,
  RunStanding,
  RunStepInput,
  SessionPlayView,
  StepPlayPlace,
  StepsOfRunView,
  TaskRunView,
  VariantFolderView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowToolAskService } from "@repo/core/modules/flow/services/flow-tool-ask/flow-tool-ask.service";

const TASKS_AT_ONCE = 50;

const OVER: ReadonlySet<RunStatus> = new Set(OVER_RUN_STATUSES);

function playOf(run: FlowRunAggregate, seq: number): SessionPlayView {
  const step = run.path().snapshotStep(seq);
  return {
    flowName: run.snapshot.name,
    skill: step?.kind === "skill" ? step.skill : null,
    done: run.path().routeAfter(seq)?.kind === "end",
    next: run.runs().targetAfter(seq),
  };
}

interface StepInRun {
  run: FlowRunAggregate;
  step: StepRunEntity;
}

function stepsBySession(
  runs: readonly FlowRunAggregate[],
  sessionIds: readonly string[],
): ReadonlyMap<string, StepInRun> {
  const asked = new Set(sessionIds);
  const steps = new Map<string, StepInRun>();
  for (const run of runs) {
    for (const step of run.steps) {
      for (const sessionId of step.sessionIds()) {
        if (asked.has(sessionId) && !steps.has(sessionId)) {
          steps.set(sessionId, { run, step });
        }
      }
    }
  }
  return steps;
}

function costStepOf(
  { run, step: played }: StepInRun,
  sessionId: string,
): FlowCostStep {
  const { seq, stepId, earlier } = played;
  const step = run.snapshot.steps.find(({ id }) => id === stepId) ?? null;
  const skill = step?.kind === "skill" ? step.skill : null;
  return {
    runId: run.id,
    seq,
    attempt:
      earlier.find((attempt) => attempt.sessionId === sessionId)?.attempt ??
      played.attempt,
    flow: run.ref.name,
    flowPersonal: run.ref.level === "personal",
    name: stepId,
    skill,
    skillPersonal:
      run.snapshot.skillVersions.find((version) => version.skill === skill)
        ?.level === "personal",
  };
}

@Injectable()
export class FlowRunReadService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly views: FlowRunViewService,
    private readonly laneViews: FlowRunLaneViewService,
    private readonly references: FlowReferenceDomainService,
    private readonly subFlows: SubFlowDomainService,
    private readonly held: FlowHeldStepViewService,
    private readonly toolAsks: FlowToolAskService,
  ) {}

  public async flowNamesOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const names = new Map<string, string>();
    for (let start = 0; start < taskIds.length; start += TASKS_AT_ONCE) {
      if (start > 0) {
        await eventLoopTurn();
      }
      const runs = await this.runs.ofTasks(
        taskIds.slice(start, start + TASKS_AT_ONCE),
      );
      for (const { taskId, ref } of runs.toSorted(
        (a, b) => b.startedAt.getTime() - a.startedAt.getTime(),
      )) {
        names.set(taskId, ref.name);
      }
    }
    return names;
  }

  public async taskRuns(taskIds: readonly string[]): Promise<TaskRunView[]> {
    const runs = await this.runs.ofTasks(taskIds);
    const children = await this.runs.childrenOf(runs.map(({ id }) => id));
    const lanes = await this.laneViews.ofTasks(taskIds);
    return runs.map((run) => this.views.node(run, { runs, children, lanes }));
  }

  public async variantFolders(taskId: string): Promise<VariantFolderView[]> {
    const folders = new Map<string, VariantFolderView>();
    for (const { status, steps } of await this.taskRuns([taskId])) {
      const played = steps.flatMap((step) => [
        step,
        ...(step.sub?.steps ?? []),
      ]);
      for (const { dir, kept } of played.flatMap(
        ({ variants }) => variants ?? [],
      )) {
        if (dir !== null) {
          folders.set(dir, { dir, kept, over: OVER.has(status) });
        }
      }
    }
    return [...folders.values()];
  }

  public async openAsks(taskId: string): Promise<OpenAskView[]> {
    const runs = await this.runs.ofTasks([taskId]);
    const children = await this.runs.childrenOf(runs.map(({ id }) => id));
    const suspended = [...runs, ...children].flatMap((run) =>
      run.steps.flatMap(({ seq }) => {
        const suspension = this.views.suspensionOf(run, seq);
        return suspension === null
          ? []
          : [
              {
                askId: StepRunEntity.idOf(run.id, seq),
                question: suspensionQuestionOf(suspension),
              },
            ];
      }),
    );
    return [...suspended, ...this.toolAsks.asksOf(taskId)];
  }

  public async openQuestionsOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const runs = await this.runs.ofTasks(taskIds);
    const children = await this.runs.childrenOf(runs.map(({ id }) => id));
    const questions = new Map<string, string>();
    for (const run of [...runs, ...children]) {
      for (const { seq } of run.steps) {
        const suspension = questions.has(run.taskId)
          ? null
          : this.views.suspensionOf(run, seq);
        if (suspension !== null) {
          questions.set(run.taskId, suspensionQuestionOf(suspension));
        }
      }
    }
    return questions;
  }

  public async stepsOfRun(runId: string): Promise<StepsOfRunView | null> {
    const run = await this.runs.getById(runId);
    return run === null
      ? null
      : this.views.steps(run, await this.laneViews.ofTasks([run.taskId]));
  }

  public async refresher(
    input: RunStepInput & { key: string },
  ): Promise<OutputRefresher | null> {
    const run = await this.runs.getById(input.runId);
    return run === null ? null : this.views.refresher(run, input);
  }

  public async run(sessionId: string): Promise<FlowRunView | null> {
    const run = await this.runs.bySessionId(sessionId);
    return run === null
      ? null
      : this.viewOf(run, run.runs().playedIn(sessionId)?.seq ?? 0);
  }

  public async playsOf(
    sessionIds: readonly string[],
  ): Promise<Map<string, SessionPlayView>> {
    const runs = await this.runs.bySessionIds(sessionIds);
    return new Map(
      sessionIds.flatMap((sessionId): [string, SessionPlayView][] => {
        const run = runs.find((each) => each.runs().playedIn(sessionId));
        const seq = run?.runs().playedIn(sessionId)?.seq;
        return run === undefined || seq === undefined
          ? []
          : [[sessionId, playOf(run, seq)]];
      }),
    );
  }

  public async costStepsOf(
    sessionIds: readonly string[],
  ): Promise<Map<string, FlowCostStep>> {
    const steps = stepsBySession(
      await this.runs.bySessionIds(sessionIds),
      sessionIds,
    );
    return new Map(
      sessionIds.flatMap((sessionId): [string, FlowCostStep][] => {
        const found = steps.get(sessionId) ?? null;
        return found === null
          ? []
          : [[sessionId, costStepOf(found, sessionId)]];
      }),
    );
  }

  public async childRunsOf(
    taskId: string,
  ): Promise<Map<string, ChildRunStart>> {
    const runs = await this.runs.ofTasks([taskId]);
    const children = await this.runs.childrenOf(runs.map(({ id }) => id));
    return new Map(
      children.flatMap((child): [string, ChildRunStart][] => {
        const start = this.subFlows.startedBy(child, runs);
        return start === null ? [] : [[child.id, start]];
      }),
    );
  }

  public async runStep({
    runId,
    seq,
  }: RunStepInput): Promise<FlowRunStepRead | null> {
    const run = await this.runs.getById(runId);
    const step = run?.stepAt(seq) ?? null;
    if (run === null || step === null) {
      return null;
    }
    return { run: await this.viewOf(run, seq), seq, taskId: run.taskId };
  }

  public async placeOfStep({
    runId,
    seq,
  }: RunStepInput): Promise<StepPlayPlace | null> {
    const run = await this.runs.getById(runId);
    return run === null
      ? null
      : { taskId: run.taskId, lane: run.isLaneAt(seq) };
  }

  public async awaitsScript({
    runId,
    seq,
    begun,
  }: AwaitsScriptInput): Promise<boolean> {
    const run = await this.runs.getById(runId);
    const step = run?.stepAt(seq) ?? null;
    return (
      step?.isIn("running") === true &&
      run?.path().snapshotStep(seq)?.kind === "script" &&
      (begun === null || step.attempt > begun)
    );
  }

  public async trailOf({ runId, seq }: RunStepInput): Promise<string[]> {
    const run = await this.runs.getById(runId);
    if (run === null) {
      return [];
    }
    return run.parent() === null ? [] : this.labelsUp(run, seq);
  }

  public async standingOf(runId: string): Promise<RunStanding | null> {
    const run = await this.runs.getById(runId);
    return (
      run && {
        taskId: run.taskId,
        flowName: run.snapshot.name,
        waitsForPerson: run.waitsForPerson(),
        hasOpenLanes: run.hasOpenLanes(),
        permissionMode: run.snapshot.launch?.permissionMode ?? null,
      }
    );
  }

  public async waitsOnFailedStep(runId: string): Promise<boolean> {
    const run = await this.runs.getById(runId);
    return (
      run?.status === "waiting" && run.currentPlay()?.isIn("failed") === true
    );
  }

  public async stepOf(
    sessionId: string,
    seq: number,
  ): Promise<FlowStepOf | null> {
    const run = await this.runs.bySessionId(sessionId);
    return run === null ? null : this.views.stepOf(run, seq);
  }

  public async movedOnFrom(sessionId: string): Promise<boolean> {
    const run = await this.runs.bySessionId(sessionId);
    return run?.movedOnFrom(sessionId) === true;
  }

  public async tellsFailureOf(sessionId: string, at: Date): Promise<boolean> {
    const run = await this.runs.bySessionId(sessionId);
    const step = run?.runs().stepOf(sessionId) ?? null;
    return (
      run !== null &&
      step !== null &&
      (run.worksAt(step.seq) ||
        (step.isIn("failed") && step.endedAt !== null && step.endedAt >= at))
    );
  }

  public async stepPlayedBy(sessionId: string): Promise<RunningStep | null> {
    const run = await this.runs.bySessionId(sessionId);
    const step = run?.playedBy(sessionId) ?? null;
    return run === null || step === null
      ? null
      : { runId: run.id, taskId: run.taskId, seq: step.seq };
  }

  public async itemLabelOf(played: PlayedStep): Promise<string | null> {
    if (!("sessionId" in played)) {
      const run = await this.runs.getById(played.runId);
      return run === null ? null : this.itemLabelUp(run, played.seq);
    }
    const run = await this.runs.bySessionId(played.sessionId);
    const seq = run?.runs().playedIn(played.sessionId)?.seq ?? null;
    return run === null || seq === null ? null : this.itemLabelUp(run, seq);
  }

  public async viewOf(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<FlowRunView> {
    const parent = await this.aboveOf(run);
    const view = this.views.of(run, { seq, parent });
    return {
      ...view,
      next: view.next ?? (await this.nextAbove(run, parent)),
      continues: view.continues && (await this.held.continues(run, seq)),
    };
  }

  private async aboveOf(
    run: FlowRunAggregate,
  ): Promise<FlowRunAggregate | null> {
    const runId = run.parent()?.runId ?? null;
    return runId === null ? null : this.runs.getById(runId);
  }

  private async nextAbove(
    run: FlowRunAggregate,
    parent: FlowRunAggregate | null,
  ): Promise<StepTarget | null> {
    const seq = run.parent()?.seq ?? null;
    if (
      parent === null ||
      seq === null ||
      !run.isOver() ||
      parent.isLaneAt(seq) ||
      parent.stepAt(seq)?.rerunAfter(run.startedAt) === true
    ) {
      return null;
    }
    return (
      parent.runs().targetAt(seq + 1) ??
      this.nextAbove(parent, await this.aboveOf(parent))
    );
  }

  private async itemLabelUp(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<string | null> {
    const item = run.stepAt(seq)?.item ?? null;
    if (item !== null) {
      return this.references.labelOf(item.value);
    }
    const parent = run.parent();
    const top = parent === null ? null : await this.runs.getById(parent.runId);
    return top === null || parent === null
      ? null
      : this.itemLabelUp(top, parent.seq);
  }

  private async labelsUp(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<string[]> {
    const item = run.stepAt(seq)?.item ?? null;
    const here =
      item === null
        ? (run.path().snapshotStep(seq)?.id ?? null)
        : this.references.labelOf(item.value);
    const parent = run.parent();
    const top = parent === null ? null : await this.runs.getById(parent.runId);
    const above =
      top === null || parent === null
        ? []
        : await this.labelsUp(top, parent.seq);
    return here === null ? above : [...above, here];
  }
}
