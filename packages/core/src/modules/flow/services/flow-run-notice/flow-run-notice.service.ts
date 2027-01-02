import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { ChildRunDueEvent } from "@repo/core/modules/flow/domain/flow-run/child-run-due.event";
import { ChildRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/child-run-ended.event";
import { ChildStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/child-step-failed.event";
import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import {
  FlowAskOpenedEvent,
  type NotifyAskInput,
  type NotifyVariant,
} from "@repo/core/modules/flow/domain/flow-run/flow-ask-opened.event";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowLanesClosingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-lanes-closing.event";
import { FlowLanesEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-lanes-ended.event";
import { FlowMergeCheckEvent } from "@repo/core/modules/flow/domain/flow-run/flow-merge-check.event";
import { FlowMergeRequestedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-merge-requested.event";
import { FlowRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-changed.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { FlowVariantEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-ended.event";
import { FlowVariantKeepRequestedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-keep-requested.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import { MergeChoiceVO } from "@repo/core/modules/flow/domain/flow-run/merge-choice/merge-choice.vo";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { TaskRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/task-run-changed.event";
import { suspensionQuestionOf } from "@repo/core/modules/flow/mappers/suspension-question.mapper";
import { FlowRunViewService } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.service";
import type { SuspensionView } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowToolStepService } from "@repo/core/modules/flow/services/flow-tool-step/flow-tool-step.service";

export const CONFIRM_CHOICES = ["approve", "reject"] as const;

const MINUTE_MS = 60_000;

export interface FlowRunChange {
  sessionId: string | null;
  taskId: string;
}

export interface WatchRunsOptions {
  signal?: AbortSignal | undefined;
}

export interface BudgetReachedNotice {
  seq: number;
  label: string;
}

export interface StepStartedInput {
  step: number;
  at: Date;
}

@Injectable()
export class FlowRunNoticeService {
  private changes = 0;
  private readonly latest = new Map<
    string,
    { told: FlowRunChange; change: number }
  >();
  private wake = Promise.withResolvers<void>();
  private readonly requested = new Map<string, string>();

  public constructor(
    private readonly events: EventBus,
    private readonly views: FlowRunViewService,
    private readonly toolSteps: FlowToolStepService,
  ) {}

  public nextChange(): Promise<void> {
    return this.wake.promise;
  }

  public changed(run: FlowRunAggregate, sessionId: string): void {
    this.events.publish(new FlowRunChangedEvent(sessionId));
    this.noted(run, sessionId);
  }

  public runChanged(run: FlowRunAggregate): void {
    this.runMoved(run);
    this.lanesClosing(run);
  }

  public runStopped(run: FlowRunAggregate): void {
    this.events.publish(
      new FlowRunStoppedEvent({ runId: run.id, taskId: run.taskId }),
    );
    this.runMoved(run);
  }

  public lanesClosing(run: FlowRunAggregate): void {
    const seqs = run.closingLanes();
    if (seqs.length > 0) {
      this.events.publish(
        new FlowLanesClosingEvent({ runId: run.id, taskId: run.taskId, seqs }),
      );
    }
  }

  public viewChanged(run: FlowRunAggregate): void {
    const sessionIds = run.runs().sessionIds();
    for (const sessionId of sessionIds) {
      this.noted(run, sessionId);
    }
    if (sessionIds.length === 0) {
      this.noted(run, null);
    }
  }

  public variantRequested(run: FlowRunAggregate): void {
    const request = run.variantRequest();
    if (request === null) {
      this.requested.delete(run.id);
      return;
    }
    const key = `${request.kind}:${String(request.seq)}`;
    if (this.requested.get(run.id) === key) {
      return;
    }
    this.requested.set(run.id, key);
    const { runId, taskId } = { runId: run.id, taskId: run.taskId };
    if (request.kind === "starting") {
      const { seq, variantStep, places } = request;
      this.events.publish(
        new FlowVariantsStartingEvent({
          runId,
          taskId,
          seq,
          variantStep,
          places,
        }),
      );
    } else if (request.kind === "setting-aside") {
      const { seq, variantStep, start, place, playedAt } = request;
      this.events.publish(
        new FlowVariantEndedEvent({
          runId,
          taskId,
          seq,
          variantStep,
          start,
          place,
          playedAt,
        }),
      );
    } else if (request.kind === "setting-aside-lanes") {
      const { seq, variantStep, start, lanes } = request;
      this.events.publish(
        new FlowLanesEndedEvent({
          runId,
          taskId,
          seq,
          variantStep,
          start,
          lanes,
        }),
      );
    } else if (request.kind === "merging") {
      const { seq, variantStep, start, lanes, laneSeqs, attempt } = request;
      this.events.publish(
        new FlowMergeRequestedEvent({
          runId,
          taskId,
          seq,
          variantStep,
          start,
          lanes,
          laneSeqs,
          attempt,
        }),
      );
    } else if (request.kind === "checking") {
      const { seq, variantStep, start, lanes, laneSeqs, attempt } = request;
      const { report, lane, leaves } = request;
      this.events.publish(
        new FlowMergeCheckEvent({
          runId,
          taskId,
          seq,
          variantStep,
          start,
          lanes,
          laneSeqs,
          attempt,
          report,
          lane,
          leaves,
        }),
      );
    } else {
      const { seq, variantStep, start, winner, keptResult, places, laneSeqs } =
        request;
      const losers = places.filter((place) => place.slug !== winner?.slug);
      this.events.publish(
        new FlowVariantKeepRequestedEvent({
          runId,
          taskId,
          seq,
          variantStep,
          start,
          winner,
          keptResult,
          losers,
          laneSeqs,
        }),
      );
    }
  }

  public versionAwaited(run: FlowRunAggregate): void {
    const waiting = run.currentStep();
    const seq = waiting?.parentSeq ?? null;
    const choice = waiting === null ? null : MergeChoiceVO.of(waiting);
    if (
      seq === null ||
      choice?.isAwaited() !== true ||
      !choice.hasNoSession()
    ) {
      return;
    }
    const names = (run.stepAt(seq)?.mergedLanes()?.waitingForAChoice() ?? [])
      .flatMap((conflict) => conflict.names)
      .join(", ");
    this.events.publish(
      new FlowStepSuspendedEvent({
        runId: run.id,
        taskId: run.taskId,
        seq,
        flow: run.snapshot.name,
        waitsFor: "answer",
        text: `Which version of ${names} should the merge keep?`,
        choices: [],
      }),
    );
  }

  public askClosed(run: FlowRunAggregate, seq: number): void {
    this.events.publish(
      new FlowAskClosedEvent({
        runId: run.id,
        seq,
        askId: StepRunEntity.idOf(run.id, seq),
      }),
    );
  }

  public budgetReached(
    run: FlowRunAggregate,
    { seq, label }: BudgetReachedNotice,
  ): void {
    const kind = run.path().snapshotStep(seq)?.kind;
    this.events.publish(
      new FlowBudgetReachedEvent({
        runId: run.id,
        taskId: run.taskId,
        seq,
        flow: run.snapshot.name,
        label,
        kind: kind === "script" || kind === "tool" ? kind : "skill",
      }),
    );
  }

  public stepStarted(
    run: FlowRunAggregate,
    { step, at }: StepStartedInput,
  ): void {
    this.events.publish(
      new FlowStepStartedEvent({
        runId: run.id,
        taskId: run.taskId,
        seq: step,
        flow: run.snapshot.name,
        level: run.ref.level,
        step: run.path().placeOf(step),
        steps: run.snapshot.steps.length,
        at,
      }),
    );
    if (run.stepAt(step)?.isIn("suspended") === true) {
      this.suspended(run, step);
    } else {
      this.scriptStarted(run, step);
    }
  }

  public scriptStarted(run: FlowRunAggregate, seq: number): void {
    const started = run.path().snapshotStep(seq);
    this.toolSteps.started(run, seq);
    if (started?.kind === "flow") {
      this.events.publish(
        new ChildRunDueEvent({
          runId: run.id,
          seq,
          item: run.stepAt(seq)?.item?.value ?? null,
        }),
      );
    }
    if (started?.kind !== "script") {
      return;
    }
    this.events.publish(
      new FlowScriptStepStartedEvent({
        runId: run.id,
        seq,
        round: run.path().playAt(seq).round,
        attempt: run.stepAt(seq)?.attempt ?? 0,
        taskId: run.taskId,
        flow: run.snapshot.name,
        script: started.script,
        timeoutMs: started.timeoutMs,
        argument: run.snapshot.argument,
        inputs: run.snapshot.inputs,
        declared: started.outputs?.map(({ key }) => key) ?? null,
        secrets: started.secrets,
        steps: run.runs().outputsBefore(seq),
        item: run.stepAt(seq)?.item?.value ?? null,
        runKey: run.key,
        stepId: started.id,
        variant: run.variantOf(seq),
        lane: run.isLaneAt(seq),
      }),
    );
  }

  public async *watch({
    signal,
  }: WatchRunsOptions): AsyncGenerator<FlowRunChange> {
    const left = leftOf(signal);
    let shown = 0;
    for (;;) {
      if (signal?.aborted === true) {
        return;
      }
      const woken = this.wake.promise;
      const fresh = [...this.latest.values()]
        .filter(({ change }) => change > shown)
        .map(({ told }) => told);
      shown = this.changes;
      yield* fresh;
      await Promise.race([woken, left]);
    }
  }

  private runMoved(run: FlowRunAggregate): void {
    this.events.publish(new TaskRunChangedEvent(run.taskId));
    const parent = run.parent();
    if (parent !== null && run.isOver()) {
      this.events.publish(new ChildRunEndedEvent({ runId: run.id, parent }));
    }
    if (parent !== null && run.hasFailedStep()) {
      this.events.publish(new ChildStepFailedEvent({ runId: run.id, parent }));
    }
    const sessionIds = run.runs().sessionIds();
    for (const sessionId of sessionIds) {
      this.changed(run, sessionId);
    }
    if (sessionIds.length === 0) {
      this.noted(run, null);
    }
    this.variantRequested(run);
  }

  private suspended(run: FlowRunAggregate, seq: number): void {
    const suspension = this.views.suspensionOf(run, seq);
    if (suspension === null) {
      return;
    }
    this.events.publish(
      new FlowStepSuspendedEvent({
        runId: run.id,
        taskId: run.taskId,
        seq,
        flow: run.snapshot.name,
        waitsFor: suspension.kind === "approval" ? "approval" : "answer",
        text: suspensionQuestionOf(suspension),
        choices: this.choicesOf(suspension),
      }),
    );
    this.askOpened(run, { seq, suspension });
  }

  public askOpenedAgain(run: FlowRunAggregate): void {
    const seq = run.currentStep()?.seq ?? null;
    const suspension = seq === null ? null : this.views.suspensionOf(run, seq);
    if (seq !== null && suspension !== null) {
      this.askOpened(run, { seq, suspension });
    }
  }

  private askOpened(
    run: FlowRunAggregate,
    { seq, suspension }: { seq: number; suspension: SuspensionView },
  ): void {
    const step = run.path().snapshotStep(seq);
    const notify = step?.notify ?? null;
    if (step === null || notify === null) {
      return;
    }
    const { script, secrets } = notify;
    this.events.publish(
      new FlowAskOpenedEvent({
        runId: run.id,
        taskId: run.taskId,
        seq,
        askId: StepRunEntity.idOf(run.id, seq),
        flow: run.snapshot.name,
        script,
        secrets,
        input: {
          ...this.askOf(suspension),
          flow: run.snapshot.name,
          run: run.id,
          step: step.id,
          with: notify.with,
        },
      }),
    );
  }

  private choicesOf(suspension: SuspensionView): string[] {
    const needsMore =
      suspension.kind === "ask" &&
      suspension.fields.some(({ required }) => required);
    return needsMore
      ? []
      : this.askOf(suspension).variants.map(({ label }) => label);
  }

  private askOf(
    suspension: SuspensionView,
  ): Pick<NotifyAskInput, "ask" | "question" | "variants"> {
    if (suspension.kind === "choice") {
      return {
        ask: "choose",
        question: suspension.question,
        variants: suspension.variants.flatMap(
          ({
            ruledOut,
            agent: _agent,
            flow: _flow,
            stepCount: _stepCount,
            durationMs,
            ...variant
          }) =>
            ruledOut === null
              ? [
                  {
                    ...plainVariant(variant.label),
                    ...variant,
                    minutes:
                      durationMs === null
                        ? null
                        : Math.ceil(durationMs / MINUTE_MS),
                  },
                ]
              : [],
        ),
      };
    }
    return suspension.kind === "ask"
      ? {
          ask: "ask",
          question: suspension.question,
          variants: suspension.buttons.map(plainVariant),
        }
      : {
          ask: "confirm",
          question: suspension.payload,
          variants: CONFIRM_CHOICES.map(plainVariant),
        };
  }

  private noted(run: FlowRunAggregate, sessionId: string | null): void {
    this.changes += 1;
    this.latest.set(sessionId ?? run.id, {
      told: { sessionId, taskId: run.taskId },
      change: this.changes,
    });
    const woken = this.wake;
    this.wake = Promise.withResolvers<void>();
    woken.resolve();
  }
}

export function plainVariant(label: string): NotifyVariant {
  return {
    label,
    rank: null,
    score: null,
    why: [],
    kind: null,
    minutes: null,
    artifacts: [],
  };
}
