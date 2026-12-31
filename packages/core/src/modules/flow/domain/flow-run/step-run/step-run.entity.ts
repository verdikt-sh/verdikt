import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { SessionExitInput } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import { MergeLanesVO } from "@repo/core/modules/flow/domain/flow-run/merge-lanes/merge-lanes.vo";
import type { PlayedStep } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import { StepAttemptsVO } from "@repo/core/modules/flow/domain/flow-run/step-attempts/step-attempts.vo";
import type {
  AttemptExit,
  EarlierAttempt,
  ItemRunInput,
  RecordedAnswer,
  ResolveRunInput,
  StartPlayInput,
  StartStepRunInput,
  StepItem,
  StepOutput,
  StepOutputs,
  StepRunProps,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import type { Answerer } from "@repo/core/modules/flow/domain/flow/answerer.types";
import type {
  ItemValue,
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  MergeReport,
  ResolveTarget,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import type { WorkflowResume } from "@repo/core/modules/flow/domain/flow/workflow-step.types";

export class StepRunEntity extends Entity<StepRunProps> {
  public static start(input: StartPlayInput): StepRunEntity {
    const step = StepRunEntity.started(input, {
      parentSeq: null,
      items: input.items,
      item: null,
    });
    step.props.replaces = input.replaces;
    if (input.suspended) {
      step.props.status = "suspended";
    }
    return step;
  }

  public keptIn(runId: string, round: number): StepRunEntity {
    return new StepRunEntity({
      id: StepRunEntity.idOf(runId, this.props.seq),
      props: {
        ...this.props,
        round,
        sessionId: null,
        notifyFailedAt: null,
        workflowRun: null,
        attempt: 0,
        earlier: [],
        exit: null,
        keptFrom: this.id,
      },
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    });
  }

  private static started(
    input: StartStepRunInput,
    place: Pick<StepRunProps, "parentSeq" | "items" | "item">,
  ): StepRunEntity {
    return new StepRunEntity({
      id: StepRunEntity.idOf(input.runId, input.seq),
      props: {
        seq: input.seq,
        stepId: input.stepId,
        round: input.round,
        ...place,
        args: input.args,
        sessionId: input.sessionId,
        status: "running",
        outputs: {},
        answer: null,
        notifyFailedAt: null,
        workflowRun: null,
        attempt: 0,
        earlier: [],
        exit: null,
        startedAt: input.at,
        endedAt: null,
        skippedAt: null,
        skippedTo: null,
        replaces: false,
        keptFrom: null,
        budgetReachedAt: null,
        failure: null,
        startCommit: null,
        merge: null,
        mergeReopened: 0,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public itemRun({
    runId,
    index,
    sessionId,
    kept,
    at,
  }: ItemRunInput): StepRunEntity | null {
    const value = this.props.items?.[index] ?? null;
    if (value === null) {
      return null;
    }
    const { seq, stepId, round, args } = this.props;
    const item = StepRunEntity.started(
      {
        runId,
        seq: seq + 1 + index,
        stepId,
        round,
        sessionId: kept === null ? sessionId : null,
        args,
        at: kept?.startedAt ?? at,
      },
      { parentSeq: seq, items: null, item: { index, value } },
    );
    if (kept !== null) {
      item.props.keptFrom = kept.from;
      item.props.outputs = kept.outputs;
      item.props.status = "success";
      item.props.endedAt = kept.endedAt;
    }
    return item;
  }

  public resolveRun({
    runId,
    seq,
    sessionId,
    lane,
    at,
  }: ResolveRunInput): StepRunEntity {
    const { stepId, round } = this.props;
    const step = StepRunEntity.started(
      { runId, seq, stepId, round, sessionId, args: null, at },
      { parentSeq: this.props.seq, items: null, item: null },
    );
    step.props.merge = {
      checked: lane === null ? [] : [lane],
      commit: null,
      failure: null,
    };
    return step;
  }

  public resolveTarget(): ResolveTarget | null {
    const { parentSeq, merge } = this.props;
    if (parentSeq === null || merge === null) {
      return null;
    }
    return new MergeLanesVO(merge).resolveTarget();
  }

  public reopens(at: Date): void {
    this.checkFails(null, at);
    this.becomes("running", at);
  }

  public mergeReopens(at: Date): void {
    this.reopens(at);
    this.props.mergeReopened += 1;
  }

  public checksAgain(at: Date): void {
    this.opensAttempt(at);
    this.reopens(at);
  }

  public mergeAttempt(): string | null {
    return this.attempts().mergeToken(this.props.mergeReopened);
  }

  public static idOf(runId: string, seq: number): string {
    return `${runId}/${String(seq)}`;
  }

  private static runIdOf(id: string): string {
    return id.slice(0, id.lastIndexOf("/"));
  }

  public get seq(): number {
    return this.props.seq;
  }

  public get stepId(): string {
    return this.props.stepId;
  }

  public get round(): number {
    return this.props.round;
  }

  public get parentSeq(): number | null {
    return this.props.parentSeq;
  }

  public get items(): readonly ItemValue[] | null {
    return this.props.items;
  }

  public get item(): StepItem | null {
    return this.props.item;
  }

  public get args(): string | null {
    return this.props.args;
  }

  public get sessionId(): string | null {
    return this.props.sessionId;
  }

  public get status(): RunStatus {
    return this.props.status;
  }

  public get outputs(): StepOutputs {
    return this.props.outputs;
  }

  public get answer(): RecordedAnswer | null {
    return this.props.answer;
  }

  public get notifyFailedAt(): Date | null {
    return this.props.notifyFailedAt;
  }

  public get workflowRun(): WorkflowResume | null {
    return this.props.workflowRun;
  }

  public get workflowRunId(): string | null {
    const { sessionId, workflowRun } = this.props;
    return workflowRun?.sessionId === sessionId ? workflowRun.runId : null;
  }

  public get attempt(): number {
    return this.props.attempt;
  }

  public get earlier(): readonly EarlierAttempt[] {
    return this.props.earlier;
  }

  public get exit(): AttemptExit | null {
    return this.props.exit;
  }

  public get startedAt(): Date {
    return this.attempts().firstStartedAt();
  }

  public get lastStartedAt(): Date {
    return this.props.startedAt;
  }

  public plays(sessionId: string): boolean {
    return this.attempts().plays(sessionId);
  }

  public sessionIds(): string[] {
    return this.attempts().sessionIds();
  }

  public durationMs(): number | null {
    return this.endedAt === null
      ? null
      : Math.max(0, this.endedAt.getTime() - this.lastStartedAt.getTime());
  }

  public rerunAfter(at: Date): boolean {
    return this.lastStartedAt.getTime() > at.getTime();
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
  }

  public get skippedAt(): Date | null {
    return this.props.skippedAt;
  }

  public get skippedTo(): string | null {
    return this.props.skippedTo;
  }

  public get keptFrom(): string | null {
    return this.props.keptFrom;
  }

  public get budgetReachedAt(): Date | null {
    return this.props.budgetReachedAt;
  }

  public get failure(): string | null {
    return this.props.failure;
  }

  public get startCommit(): string | null {
    return this.props.startCommit;
  }

  public get merge(): MergeReport | null {
    return this.props.merge;
  }

  public get mergeReopened(): number {
    return this.props.mergeReopened;
  }

  public mergedLanes(): MergeLanesVO | null {
    const { merge } = this.props;
    return merge === null || merge.checked.length === 0
      ? null
      : new MergeLanesVO(merge);
  }

  public checkFails(failure: MergeReport["failure"], at: Date): void {
    if (this.props.merge !== null) {
      this.props.merge = { ...this.props.merge, failure };
    }
    this.touch(at);
  }

  public merged(report: MergeReport, at: Date): void {
    this.props.merge = report;
    this.touch(at);
  }

  public fails(reason: string, at: Date): void {
    this.props.failure = reason;
    this.touch(at);
  }

  public startsFrom(commit: string | null, at: Date): void {
    this.props.startCommit = commit;
    this.touch(at);
  }

  public reachesBudget(at: Date): void {
    this.props.budgetReachedAt = at;
    this.touch(at);
  }

  public keptRunId(): string | null {
    const from = this.props.keptFrom;
    return from === null ? null : StepRunEntity.runIdOf(from);
  }

  public isKept(): boolean {
    return this.props.keptFrom !== null;
  }

  public isIn(status: RunStatus): boolean {
    return this.props.status === status;
  }

  public becomes(status: RunStatus, at: Date): void {
    this.props.status = status;
    this.props.endedAt = null;
    this.props.skippedAt = null;
    this.props.skippedTo = null;
    if (status === "running") {
      this.props.failure = null;
    }
    this.touch(at);
  }

  public played(): PlayedStep {
    const { stepId, seq, round, parentSeq, status, outputs } = this.props;
    return {
      stepId,
      seq,
      round,
      parentSeq,
      status,
      outputs,
      ended: this.props.endedAt !== null,
      skipped: this.props.skippedAt !== null,
      skippedTo: this.props.skippedTo,
      replaces: this.props.replaces,
    };
  }

  public isHeld(): boolean {
    return this.props.status === "waiting" && this.props.endedAt !== null;
  }

  public holds(at: Date): void {
    this.props.status = "waiting";
    this.props.endedAt = at;
    this.touch(at);
  }

  public records(outputs: StepOutputs, at: Date): void {
    this.props.outputs = { ...outputs };
    this.touch(at);
  }

  public recordsAnswerer(answerer: Answerer, at: Date): void {
    this.props.answer = { ...answerer, at };
    this.touch(at);
  }

  public notifyFails(at: Date): void {
    this.props.notifyFailedAt = at;
    this.touch(at);
  }

  public adds({ key, value }: StepOutput, at: Date): void {
    this.props.outputs = { ...this.props.outputs, [key]: value };
    this.touch(at);
  }

  public losesSession(at: Date): void {
    this.props.sessionId = null;
    this.touch(at);
  }

  public runsWorkflow(runId: string, at: Date): void {
    const { sessionId } = this.props;
    this.props.workflowRun = sessionId === null ? null : { sessionId, runId };
    this.touch(at);
  }

  public resumesWorkflow(earlier: WorkflowResume, at: Date): void {
    this.props.workflowRun = earlier;
    this.touch(at);
  }

  public exits({ sessionId, exit, at }: SessionExitInput): void {
    Object.assign(this.props, this.attempts().exited({ sessionId, exit }));
    this.touch(at);
  }

  public reruns(sessionId: string | null, at: Date): void {
    this.opensAttempt(at);
    const { merge, parentSeq } = this.props;
    this.resumes(sessionId, at);
    if (merge !== null) {
      this.props.merge = new MergeLanesVO(merge).onRetry(parentSeq !== null);
    }
  }

  private opensAttempt(at: Date): void {
    Object.assign(this.props, this.attempts().next(at));
    this.props.budgetReachedAt = null;
    this.props.mergeReopened = 0;
  }

  private attempts(): StepAttemptsVO {
    return new StepAttemptsVO(this.props);
  }

  public resumes(sessionId: string | null, at: Date): void {
    this.props.sessionId = sessionId;
    this.props.merge = null;
    this.becomes("running", at);
  }

  public suspendsAgain(at: Date): void {
    this.props.sessionId = null;
    this.becomes("suspended", at);
  }

  public isUnfinished(): boolean {
    return this.props.endedAt === null || this.isHeld();
  }

  public skips(at: Date): void {
    this.props.skippedAt = at;
    this.touch(at);
  }

  public leadsTo(target: string, at: Date): void {
    this.props.skippedTo = target;
    this.touch(at);
  }

  public skipsTo(target: string, at: Date): void {
    this.props.skippedAt = at;
    this.props.skippedTo = target;
    this.touch(at);
  }

  public ends(status: RunStatus, at: Date): void {
    this.props.status = status;
    this.props.endedAt = at;
    this.touch(at);
  }
}
