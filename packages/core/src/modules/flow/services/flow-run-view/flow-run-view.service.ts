import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  OUTCOME_OUTPUT,
  type SnapshotNotify,
  type SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import {
  FlowReferenceDomainService,
  MASK,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";
import { StepOrderVO } from "@repo/core/modules/flow/domain/step-order/step-order.vo";
import { RunLanes } from "@repo/core/modules/flow/services/flow-run-lane-view/flow-run-lane-view.service";
import { FlowRunMergeViewService } from "@repo/core/modules/flow/services/flow-run-merge-view/flow-run-merge-view.service";
import type {
  FlowRunStepView,
  NotifyView,
  SuspensionView,
  RecordedAnswerView,
  FlowRunView,
  TaskRunStepView,
  RunVariantView,
  StepOutputView,
  TaskOutputView,
  OutputRefresher,
  TaskRunView,
  StepRunView,
  StepEdgeView,
  StepWithRunsView,
  StepsOfRunView,
  FlowStepOf,
  LanedRun,
  NodeInput,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { variantDirOf } from "@repo/sdk/variant-path";
import { variantDocumentsOf } from "@repo/server-contract/document-path";

@Injectable()
export class FlowRunViewService {
  public constructor(
    private readonly expansion: FlowExpansionDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly suspension: StepSuspensionDomainService,
    private readonly resolution: FlowResolutionDomainService,
    private readonly overrides: ItemOverrideDomainService,
    private readonly merges: FlowRunMergeViewService,
  ) {}

  public node(
    run: FlowRunAggregate,
    { runs, lanes = new RunLanes() }: NodeInput,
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
      status: run.status,
      currentSeq: current?.seq ?? null,
      stepIndex: current === null ? 0 : run.path().placeOf(current.seq),
      stepCount: run.snapshot.steps.length,
      steps: run.steps.flatMap((one) => this.stepRunOf(laned, one) ?? []),
      outputs: this.lastOutputsOf(run),
    };
  }

  public steps(run: FlowRunAggregate, lanes = new RunLanes()): StepsOfRunView {
    const statuses = run.path().statuses();
    return {
      startedAt: run.startedAt.toISOString(),
      base: run.source?.kind === "base" ? run.source.ref : null,
      steps: run.snapshot.steps.map((step, index): StepWithRunsView => ({
        id: step.id,
        does: this.resolution.doesOf(step),
        next: this.edgesOf(run, index),
        status: statuses[index] ?? null,
        session: step.kind === "skill" ? step.session : null,
        max: step.route?.max ?? null,
        stepRuns: run.steps.flatMap((played): StepRunView[] => {
          const stepRun =
            played.stepId === step.id
              ? this.stepRunOf({ run, lanes }, played)
              : null;
          return stepRun === null
            ? []
            : [
                {
                  ...stepRun,
                  outputs: this.outputsOf(step, played),
                  answer: run.path().answerAt(played.seq),
                  startedAt: played.startedAt.toISOString(),
                  endedAt: played.endedAt?.toISOString() ?? null,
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
        };
  }

  public of(run: FlowRunAggregate, seq: number): FlowRunView {
    const recorded = run.runs().outputsById();
    const statuses = run.path().statuses();
    const after = run.path().routeAfter(seq);
    const viewed = run.stepAt(seq);
    return {
      runId: run.id,
      status: run.status,
      flowName: run.snapshot.name,
      source: run.source,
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
            transition: "goes-on",
            status,
            round,
          };
        }
        return step.kind === "skill"
          ? {
              kind: "skill",
              skill: step.skill,
              args: played?.args ?? step.args,
              prompt: this.expansion.promptOf(run.snapshot, {
                index,
                round,
                outputs,
                variants,
                masked: true,
                item: played?.item?.value ?? null,
                args: played?.args ?? null,
              }),
              transition: step.transition,
              status,
              round,
            }
          : {
              kind: "script",
              id: step.id,
              path: step.script.path,
              transition: "goes-on",
              outputs: { ...recorded[step.id]?.outputs },
              status,
              round,
            };
      }),
      seq,
      stepIndex: run.path().placeOf(seq),
      round: run.path().playAt(seq).round,
      missing: run.heldFor(seq),
      stop: run.currentStep()?.seq === seq ? run.path().stop() : null,
      paused: run.isPaused(),
      suspension: this.suspensionOf(run, seq),
      answer: this.answerOf(run, seq),
      done: after?.kind === "end",
      upcoming: after?.kind === "step" ? after.index : null,
      next: run.runs().targetAt(seq + 1),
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
          ({ label, kind, minutes, rank, score, why }) => ({
            label,
            kind,
            minutes,
            rank,
            score,
            why,
            dir: ran.find((one) => one.label === label)?.dir ?? null,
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
    { seq, key }: { seq: number; key: string },
  ): OutputRefresher | null {
    const play = run.steps.find((step) => step.seq === seq) ?? null;
    const step =
      run.snapshot.steps.find(({ id }) => id === play?.stepId) ?? null;
    if (play === null || step === null) {
      return null;
    }
    const shown =
      this.outputsOf(step, play).find((output) => output.key === key) ?? null;
    const refresh =
      step.outputs?.find((output) => output.key === key)?.refresh ?? null;
    if (shown === null || refresh === null) {
      return null;
    }
    return { taskId: run.taskId, script: refresh, value: shown.value };
  }

  private lastOutputsOf(run: FlowRunAggregate): TaskOutputView[] {
    return run.snapshot.steps.flatMap((step, stepIndex) => {
      const last =
        run.steps.findLast(
          (play) => play.stepId === step.id && play.parentSeq === null,
        ) ?? null;
      if (last === null) {
        return [];
      }
      const plays =
        last.items === null
          ? [last]
          : run.steps.filter((play) => play.parentSeq === last.seq);
      return plays.flatMap((play) =>
        this.outputsOf(step, play).map((output) => ({
          ...output,
          seq: play.seq,
          stepId: step.id,
          stepIndex,
        })),
      );
    });
  }

  private outputsOf(step: SnapshotStep, play: StepRunEntity): StepOutputView[] {
    return (step.outputs ?? []).flatMap((declared) => {
      const value = play.outputs[declared.key] ?? null;
      return declared.secret || value === null || value === ""
        ? []
        : [
            {
              key: declared.key,
              value,
              type: declared.type,
              refresh: declared.refresh?.path ?? null,
              show: declared.show,
            },
          ];
    });
  }

  private stepRunOf(
    { run, lanes }: LanedRun,
    step: StepRunEntity,
  ): TaskRunStepView | null {
    const target = run.runs().targetAt(step.seq);
    if (
      target === null ||
      (step.items !== null && !run.variantsNeverStarted(step.seq))
    ) {
      return null;
    }
    const list =
      step.parentSeq === null
        ? null
        : (run.stepAt(step.parentSeq)?.items ?? null);
    return {
      seq: step.seq,
      stepId: step.stepId,
      round: step.round,
      looped: run.steps.some(
        (other) => other.stepId === step.stepId && other.round !== step.round,
      ),
      status: step.status,
      target,
      kept: step.isKept(),
      item:
        step.item === null
          ? null
          : {
              index: step.item.index,
              count: list?.length ?? 0,
              label: this.references.listsSecret(step.stepId, run.snapshot)
                ? MASK
                : this.references.labelOf(step.item.value),
            },
      variants: this.variantsOf({ run, lanes }, step.seq),
      keepFailure: run.keepsVariantStep(step.seq) ? step.failure : null,
      lane: lanes.laneOf(run, step),
      workspace: run.workspaceAt(step.seq),
      ...this.merges.viewsOf(run, {
        step,
        doesOf: (next) => this.resolution.doesOf(next),
      }),
    };
  }

  private variantsOf(
    { run, lanes }: LanedRun,
    seq: number,
  ): RunVariantView[] | null {
    const list = run.variantListAt(seq);
    const step = run.path().snapshotStep(seq);
    if (list === null || step === null) {
      return null;
    }
    const unstarted = run.variantsNeverStarted(seq)
      ? (run.stepAt(seq)?.failure ?? null)
      : null;
    return list.variants.map(({ value, place, played }, index) => {
      const label = this.references.labelOf(value);
      const started =
        step.kind === "skill" ? this.overrides.applied(step, value) : null;
      return {
        label,
        rank: index + 1,
        status: played?.status ?? null,
        kept:
          list.kept === null ? null : list.kept === label ? "kept" : "not-kept",
        skill: started?.skill ?? null,
        model: started?.model ?? null,
        dir: place === null ? null : variantDirOf(place),
        documents: place === null ? null : variantDocumentsOf(place.slug),
        seq: played?.seq ?? null,
        budget: this.overrides.budgetOf(step, value),
        budgetReached: (played?.budgetReachedAt ?? null) !== null,
        failure: played?.failure ?? (index === 0 ? unstarted : null),
        worktree: lanes.worktreeOf(run.id, played),
      };
    });
  }
}
