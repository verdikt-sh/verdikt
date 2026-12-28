import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  OUTCOME_OUTPUT,
  type SnapshotNotify,
  type SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  isSessionStepKind,
  type SessionStepKind,
} from "@repo/core/modules/flow/domain/flow/session-step.types";
import {
  FlowExpansionDomainService,
  type StepAt,
} from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";
import { StepOrderVO } from "@repo/core/modules/flow/domain/step-order/step-order.vo";
import { shownSourceOf } from "@repo/core/modules/flow/services/flow-detail-view/flow-detail-view.service";
import { FlowHeldStepViewService } from "@repo/core/modules/flow/services/flow-held-step-view/flow-held-step-view.service";
import { RunLanes } from "@repo/core/modules/flow/services/flow-run-lane-view/flow-run-lane-view.service";
import { FlowRunMergeViewService } from "@repo/core/modules/flow/services/flow-run-merge-view/flow-run-merge-view.service";
import { FlowRunRowService } from "@repo/core/modules/flow/services/flow-run-row/flow-run-row.service";
import type {
  FlowRunStepView,
  FlowRunView,
  FlowStepOf,
  NodeInput,
  NotifyView,
  OfInput,
  OutputRefresher,
  RecordedAnswerView,
  StepEdgeView,
  StepRunView,
  StepWithRunsView,
  StepsOfRunView,
  SuspensionView,
  TaskOutputView,
  TaskRunStepView,
  TaskRunView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowToolAskViewService } from "@repo/core/modules/flow/services/flow-tool-ask/flow-tool-ask-view.service";
import { FlowToolStepService } from "@repo/core/modules/flow/services/flow-tool-step/flow-tool-step.service";
import { SubFlowViewService } from "@repo/core/modules/flow/services/sub-flow-view/sub-flow-view.service";
import { AGENT_BEFORE_NAMES } from "@repo/core/modules/session/session.service";

@Injectable()
export class FlowRunViewService {
  public constructor(
    private readonly expansion: FlowExpansionDomainService,
    private readonly suspension: StepSuspensionDomainService,
    private readonly resolution: FlowResolutionDomainService,
    private readonly merges: FlowRunMergeViewService,
    private readonly agents: StepAgentDomainService,
    private readonly rows: FlowRunRowService,
    private readonly subFlows: SubFlowViewService,
    private readonly held: FlowHeldStepViewService,
    private readonly references: FlowReferenceDomainService,
    private readonly toolSteps: FlowToolStepService,
    private readonly toolAsks: FlowToolAskViewService,
  ) {}

  public node(
    run: FlowRunAggregate,
    { runs, children, lanes = new RunLanes() }: NodeInput,
  ): TaskRunView {
    const current = run.currentStep();
    const laned = { run, lanes };
    return {
      taskId: run.taskId,
      runId: run.id,
      flowName: run.snapshot.name,
      number: run.numberIn(runs),
      keptFrom: run.keptFromNumberIn(runs),
      numbered: run.isOneOfManyIn(runs),
      level: run.ref.level,
      status: this.toolAsks.statusOf(run),
      stop: run.path().stop(),
      paused: run.isPaused(),
      currentSeq: current?.seq ?? null,
      stepIndex: current === null ? 0 : run.path().placeOf(current.seq),
      stepCount: run.snapshot.steps.length,
      steps: run.steps.flatMap((step): TaskRunStepView[] => {
        const row = this.rows.rowOf(laned, step);
        return row === null
          ? []
          : [
              {
                ...row,
                sub: this.subFlows.subOf({ run, step, children, lanes }),
              },
            ];
      }),
      outputs: this.lastOutputsOf(run),
      agent: run.snapshot.launch?.agent ?? AGENT_BEFORE_NAMES,
    };
  }

  public steps(run: FlowRunAggregate, lanes = new RunLanes()): StepsOfRunView {
    const statuses = this.toolAsks.statusesOf(run);
    return {
      startedAt: run.startedAt.toISOString(),
      source: shownSourceOf(run.source),
      inputs: this.references.shownInputs(run.snapshot),
      steps: run.snapshot.steps.map((step, index): StepWithRunsView => ({
        id: step.id,
        kind: step.kind,
        does: this.resolution.doesOf(step),
        next: this.edgesOf(run, index),
        status: statuses[index] ?? null,
        session: step.kind === "skill" ? step.session : null,
        max: step.route?.max ?? null,
        agent: this.rows.agentOf(step),
        stepRuns: run.steps.flatMap((played): StepRunView[] => {
          const stepRun =
            played.stepId === step.id
              ? this.rows.rowOf({ run, lanes }, played)
              : null;
          return stepRun === null
            ? []
            : [
                {
                  ...stepRun,
                  outputs: this.rows.outputsOf(step, played),
                  answer: this.givenAt(run, played),
                  ...this.held.playedOf(played),
                },
              ];
        }),
      })),
    };
  }

  public stepOf(run: FlowRunAggregate, seq: number): FlowStepOf | null {
    const index = run.path().indexAt(seq);
    const step = run.path().snapshotStep(seq);
    return index === null || step === null
      ? null
      : {
          flow: run.snapshot.name,
          level: run.ref.level,
          run: run.id,
          step: index,
          steps: run.snapshot.steps.length,
          skill: this.resolution.snapshotLabelOf(step),
          callsSkill: step.kind === "skill",
        };
  }

  public of(run: FlowRunAggregate, { seq, parent }: OfInput): FlowRunView {
    const recorded = run.runs().outputsById();
    const statuses = this.toolAsks.statusesOf(run);
    const after = run.path().routeAfter(seq);
    const viewed = run.stepAt(seq);
    return {
      runId: run.id,
      status: this.toolAsks.statusOf(run),
      flowName: run.snapshot.name,
      source: shownSourceOf(run.source),
      steps: run.snapshot.steps.map((step, index): FlowRunStepView => {
        const played = this.playedOf(run, { viewed, stepId: step.id });
        const status = statuses[index] ?? null;
        const round = played?.round ?? 0;
        const outputs =
          played === null ? recorded : run.runs().outputsBefore(played.seq);
        const variants = played === null ? {} : run.variantsBefore(played.seq);
        if (step.kind === "choose" || step.kind === "merge") {
          return this.merges.joinViewOf(step, { status, round });
        }
        const returned = { ...recorded[step.id]?.outputs };
        const shown = { status, round, outputs: returned };
        if (step.kind === "tool") {
          return this.toolSteps.viewOf(run, { step, played, shown });
        }
        if (step.kind === "script" || step.kind === "flow") {
          return this.goesOnStepOf(step, shown);
        }
        if (step.kind === "ask") {
          return {
            kind: "ask",
            id: step.id,
            question: this.expansion.questionOf(run.snapshot, {
              index,
              round,
              outputs,
              variants,
            }),
            transition: step.transition,
            status,
            round,
          };
        }
        return this.sessionStepOf(run, {
          step,
          at: { index, round, outputs, variants },
          played,
          status,
        });
      }),
      seq,
      stepIndex: run.path().placeOf(seq),
      round: run.path().playAt(seq).round,
      missing: run.heldFor(seq),
      stop: run.stopAt(seq),
      paused: run.isPaused(),
      conflict: run.unresolvedConflict(),
      suspension: this.suspensionOf(run, seq),
      answer: this.answerOf(run, seq),
      done: after?.kind === "end",
      upcoming: after?.kind === "step" ? after.index : null,
      next: run.runs().targetAfter(seq),
      parent: this.subFlows.parentOf({ run, parent }),
      ...this.held.viewOf(run, seq),
    };
  }

  private playedOf(
    run: FlowRunAggregate,
    { viewed, stepId }: { viewed: StepRunEntity | null; stepId: string },
  ): StepRunEntity | null {
    if (viewed?.stepId === stepId && viewed.items === null) {
      return viewed;
    }
    return (
      run.steps.findLast(
        (play) => play.stepId === stepId && play.items === null,
      ) ?? null
    );
  }

  private sessionStepOf(
    run: FlowRunAggregate,
    {
      step,
      at,
      played,
      status,
    }: {
      step: Extract<SnapshotStep, { kind: SessionStepKind }>;
      at: Pick<StepAt, "index" | "round" | "outputs" | "variants">;
      played: StepRunEntity | null;
      status: FlowRunStepView["status"];
    },
  ): FlowRunStepView {
    const start = {
      ...at,
      masked: true,
      item: played?.item?.value ?? null,
      args: played?.args ?? null,
    };
    const shown = { args: played?.args ?? step.args, status, round: at.round };
    if (step.kind === "skill") {
      return {
        kind: "skill",
        id: step.id,
        skill: step.skill,
        version: this.rows.skillVersionOf(run, { step, item: start.item }),
        prompt: this.expansion.promptOf(run.snapshot, start),
        transition: step.transition,
        ...shown,
      };
    }
    return {
      kind: "workflow",
      workflow: step.workflow,
      prompt: this.expansion.workflowStartOf(run.snapshot, {
        ...start,
        seq: played?.seq ?? 0,
        copy: step.script.path,
        resume: null,
      }).prompt,
      transition: step.transition,
      ...shown,
    };
  }

  private goesOnStepOf(
    step: Extract<SnapshotStep, { kind: "script" | "flow" }>,
    played: Pick<FlowRunStepView, "status" | "round"> & {
      outputs: Record<string, string>;
    },
  ): FlowRunStepView {
    return step.kind === "flow"
      ? {
          kind: "flow",
          id: step.id,
          flow: step.flow.ref.name,
          foreach: step.foreach !== null,
          transition: step.transition,
          ...played,
        }
      : {
          kind: "script",
          id: step.id,
          path: step.script.path,
          transition: step.transition,
          ...played,
        };
  }

  public suspensionOf(
    run: FlowRunAggregate,
    seq: number,
  ): SuspensionView | null {
    const played = run.stepAt(seq);
    if (played === null || !played.isIn("suspended") || run.isOver()) {
      return null;
    }
    const index = run.path().indexAt(seq);
    const step = run.path().snapshotStep(seq);
    if (index === null || step === null) {
      return null;
    }
    const at = {
      index,
      round: played.round,
      outputs: run.runs().outputsBefore(seq),
      variants: run.variantsBefore(seq),
    };
    const notify = this.notifyOf(step.notify, played);
    if (step.kind === "choose") {
      const choice = run.choiceAt(seq);
      const ran = at.variants[step.variants]?.variants ?? [];
      return {
        kind: "choice",
        question: step.question,
        variants: (choice?.variants ?? []).map(
          ({
            label,
            kind,
            agent,
            flow,
            stepCount,
            durationMs,
            rank,
            score,
            why,
            ruledOut,
          }) => ({
            label,
            kind,
            agent: isSessionStepKind(kind) ? this.agents.agentOf(agent) : null,
            flow,
            stepCount,
            durationMs,
            rank,
            score,
            why,
            dir: ran.find((one) => one.label === label)?.dir ?? null,
            ruledOut,
          }),
        ),
        suggested: choice?.suggested ?? null,
        reasons: choice?.reasons ?? [],
        variantStep: run.keepsVariantStep(seq),
        notify,
      };
    }
    return step.kind === "ask"
      ? {
          kind: "ask",
          question: this.expansion.questionOf(run.snapshot, at),
          fields: step.fields,
          buttons: this.suspension.buttonsOf(step),
          continues: this.suspension.continues(step),
          notify,
        }
      : {
          kind: "approval",
          payload: this.expansion.payloadOf(run.snapshot, {
            ...at,
            masked: true,
            item: null,
            args: played.args,
          }),
          notify,
        };
  }

  private notifyOf(
    notify: SnapshotNotify | null,
    played: StepRunEntity,
  ): NotifyView | null {
    return notify === null
      ? null
      : { script: notify.script.path, failed: played.notifyFailedAt !== null };
  }

  private givenAt(run: FlowRunAggregate, played: StepRunEntity): string | null {
    if (played.isIn("canceled")) {
      return null;
    }
    return run.path().snapshotStep(played.seq)?.kind === "choose"
      ? (this.answerOf(run, played.seq)?.choice ?? null)
      : run.path().answerAt(played.seq);
  }

  public answerOf(
    run: FlowRunAggregate,
    seq: number,
  ): RecordedAnswerView | null {
    const played = run.stepAt(seq);
    const answer = played?.answer ?? null;
    const step = run.path().snapshotStep(seq);
    if (played === null || answer === null || step === null) {
      return null;
    }
    const { at, ...answerer } = answer;
    return {
      ...answerer,
      choice:
        step.kind === "choose"
          ? (played.outputs[OUTCOME_OUTPUT] ?? null)
          : step.kind === "ask"
            ? run.path().answerAt(seq)
            : played.isIn("canceled")
              ? "rejected"
              : "approved",
      at,
    };
  }

  private edgesOf(run: FlowRunAggregate, index: number): StepEdgeView[] {
    const steps = run.snapshot.steps;
    const step = steps[index];
    if (step === undefined) {
      return [];
    }
    const order = new StepOrderVO({ ids: steps.map(({ id }) => id) });
    const taken = this.takenFrom(run, step);
    return order.edgesFrom(index, step.route).map((shown) => ({
      ...shown,
      taken: taken.some(
        (one) =>
          one.to === shown.to &&
          (shown.answer === null || one.answer === shown.answer),
      ),
    }));
  }

  private takenFrom(
    run: FlowRunAggregate,
    step: SnapshotStep,
  ): { to: string | null; answer: string | null }[] {
    const plays = run.steps.filter(({ parentSeq }) => parentSeq === null);
    return plays.flatMap((play, at) => {
      if (play.stepId !== step.id) {
        return [];
      }
      const after = plays[at + 1];
      if (after === undefined && run.status !== "success") {
        return [];
      }
      return [
        {
          to: after?.stepId ?? null,
          answer: run.path().answerAt(play.seq),
        },
      ];
    });
  }

  public refresher(
    run: FlowRunAggregate,
    at: { seq: number; key: string },
  ): OutputRefresher | null {
    return this.rows.refresherOf(run, at);
  }

  private lastOutputsOf(run: FlowRunAggregate): TaskOutputView[] {
    return run.snapshot.steps.flatMap((step, stepIndex) => {
      const last = run.runs().lastPlayOf(step.id);
      if (last === null) {
        return [];
      }
      const plays =
        last.items === null
          ? [last]
          : run.steps.filter((play) => play.parentSeq === last.seq);
      return plays.flatMap((play) =>
        this.rows.outputsOf(step, play).map((output) => ({
          ...output,
          seq: play.seq,
          stepId: step.id,
          stepIndex,
        })),
      );
    });
  }
}
