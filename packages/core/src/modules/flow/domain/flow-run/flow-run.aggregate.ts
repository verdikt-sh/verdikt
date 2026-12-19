import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  type FlowEventKey,
  FlowEventVO,
} from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import type {
  AdvanceInput,
  Entered,
  EnterInput,
  FinishInput,
  FlowRunProps,
  GoneOn,
  GoOnInput,
  MarkInput,
  OneMoreRoundInput,
  OutputInput,
  RecordInput,
  ReplyEndInput,
  RerunInput,
  ScriptEnd,
  ScriptEndInput,
  StartFlowRunInput,
  StepStartInput,
  TakenBackStep,
  WorkStartInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import { RunPathVO } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { StepRunsEntity } from "@repo/core/modules/flow/domain/flow-run/step-runs/step-runs.entity";
import {
  type FlowRef,
  type FlowSnapshot,
  type FlowSource,
  OVER_RUN_STATUSES,
  type RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";

const OVER: ReadonlySet<RunStatus> = new Set(OVER_RUN_STATUSES);

export class FlowRunAggregate extends Entity<FlowRunProps> {
  #pendingEvents: FlowEventVO[] = [];
  #takenBack: TakenBackStep[] = [];

  public static start(input: StartFlowRunInput): FlowRunAggregate {
    const run = new FlowRunAggregate({
      id: input.id,
      props: {
        taskId: input.taskId,
        ref: input.ref,
        source: input.source,
        snapshot: input.snapshot,
        status: "running",
        steps: [],
        startedAt: input.at,
        endedAt: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
    run.entersStep({ index: 0, sessionId: input.sessionId, at: input.at });
    return run;
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get ref(): FlowRef {
    return this.props.ref;
  }

  public get source(): FlowSource | null {
    return this.props.source;
  }

  public get snapshot(): FlowSnapshot {
    return this.props.snapshot;
  }

  public get status(): RunStatus {
    return this.props.status;
  }

  public get steps(): readonly StepRunEntity[] {
    return this.props.steps;
  }

  public get startedAt(): Date {
    return this.props.startedAt;
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
  }

  public stepAt(seq: number): StepRunEntity | null {
    return this.props.steps.find((step) => step.seq === seq) ?? null;
  }

  public runs(): StepRunsEntity {
    return new StepRunsEntity({
      id: this.id,
      props: { snapshot: this.props.snapshot, steps: this.props.steps },
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    });
  }

  public currentStep(): StepRunEntity | null {
    return this.props.steps.at(-1) ?? null;
  }

  public path(): RunPathVO {
    return new RunPathVO({
      steps: this.props.snapshot.steps,
      played: this.props.steps.map((step) => step.played()),
      runStatus: this.props.status,
    });
  }

  public isOver(): boolean {
    return OVER.has(this.props.status);
  }

  public heldFor(seq: number): string[] {
    return this.stepAt(seq)?.isHeld() === true
      ? this.path().missingOf(seq)
      : [];
  }

  public get pendingEvents(): readonly FlowEventVO[] {
    return this.#pendingEvents;
  }

  public get takenBack(): readonly TakenBackStep[] {
    return this.#takenBack;
  }

  public saved(): void {
    this.#pendingEvents = [];
    this.#takenBack = [];
  }

  public advance({
    fromSeq,
    nextSessionId,
    at,
  }: AdvanceInput): StepRunEntity | null {
    const current = this.currentStep();
    if (
      current?.seq !== fromSeq ||
      this.isOver() ||
      this.path().isHeldOnRoute()
    ) {
      return null;
    }
    if (
      this.runs().isLastOfPlay(current) &&
      this.path().routeOf(fromSeq).kind === "end"
    ) {
      return null;
    }
    if (this.path().missingOf(fromSeq).length > 0) {
      this.holds(current, at);
      return null;
    }
    const gone = this.goesOn({
      current,
      status: "success",
      nextSessionId,
      at,
    });
    return gone.kind === "next" ? gone.step : null;
  }

  public scriptEnded({
    seq,
    status,
    nextSessionId,
    outputs,
    at,
  }: ScriptEndInput): ScriptEnd {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      this.path().snapshotStep(seq)?.kind !== "script" ||
      !current.isIn("running") ||
      this.isOver()
    ) {
      return { kind: "ignored" };
    }
    current.records(outputs, at);
    if (
      status === "error" ||
      (status === "failed" && !this.path().decides(seq))
    ) {
      this.finish({ current, status: "failed", at });
      return { kind: "over", status: "failed" };
    }
    if (status === "success" && this.path().missingOf(seq).length > 0) {
      this.holds(current, at);
      return { kind: "held" };
    }
    return this.goesOn({ current, status, nextSessionId, at });
  }

  public replyEnded({ seq, marker, at }: ReplyEndInput): boolean {
    const current = this.currentStep();
    const step = this.path().snapshotStep(seq);
    if (
      current?.seq !== seq ||
      step === null ||
      this.isOver() ||
      this.path().isHeldOnRoute()
    ) {
      return false;
    }
    const routed = this.path().routeOf(seq);
    if (
      routed.kind === "end" &&
      this.runs().isLastOfPlay(current) &&
      (step.transition === "waits" || marker)
    ) {
      if (this.path().missingOf(seq).length > 0) {
        this.holds(current, at);
        return true;
      }
      this.finish({ current, status: "success", at });
      return true;
    }
    if (this.props.status === "waiting" && current.isIn("waiting")) {
      return false;
    }
    this.marks({ step: current, status: "waiting", at });
    this.props.status = "waiting";
    this.touch(at);
    return true;
  }

  public recordOutput({ seq, output, at }: OutputInput): boolean {
    const current = this.currentStep();
    if (current?.seq !== seq || this.isOver()) {
      return false;
    }
    current.adds(output, at);
    this.touch(at);
    return true;
  }

  public entered({ seq, output, nextSessionId, at }: EnterInput): Entered {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      !current.isHeld() ||
      !this.path().missingOf(seq).includes(output.key) ||
      !this.recordOutput({ seq, output, at })
    ) {
      return { kind: "ignored" };
    }
    if (this.path().missingOf(seq).length > 0) {
      return { kind: "recorded" };
    }
    const gone = this.goesOn({
      current,
      status: "success",
      nextSessionId,
      at,
    });
    return gone.kind === "held" ? { kind: "recorded" } : gone;
  }

  public oneMoreRound({
    seq,
    nextSessionId,
    at,
  }: OneMoreRoundInput): StepRunEntity | null {
    const current = this.currentStep();
    if (current?.seq !== seq || this.path().stop()?.kind !== "limit") {
      return null;
    }
    const status = current.isIn("failed") ? "failed" : "success";
    const gone = this.goesOn({
      current,
      status,
      beyondLimit: true,
      nextSessionId,
      at,
    });
    return gone.kind === "next" ? gone.step : null;
  }

  public rerun({ seq, sessionId, at }: RerunInput): StepRunEntity | null {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      this.isOver() ||
      !(
        (current.isHeld() && this.path().missingOf(seq).length > 0) ||
        this.path().stop() !== null
      )
    ) {
      return null;
    }
    current.reruns(sessionId, at);
    this.runs().parentOf(current)?.becomes("running", at);
    this.props.status = "running";
    this.record({
      content: {
        type: "step-start",
        payload: { stepId: current.stepId, round: current.round, sessionId },
      },
      seq,
      at,
    });
    this.touch(at);
    return current;
  }

  public workStarted({ seq, at }: WorkStartInput): boolean {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      this.isOver() ||
      (this.props.status === "running" && current.isIn("running"))
    ) {
      return false;
    }
    this.marks({ step: current, status: "running", at });
    this.props.status = "running";
    this.touch(at);
    return true;
  }

  public interrupt(at: Date): boolean {
    const current = this.currentStep();
    if (current === null || this.props.status !== "running") {
      return false;
    }
    if (this.path().snapshotStep(current.seq)?.kind === "script") {
      this.finish({ current, status: "failed", at });
      return true;
    }
    this.marks({ step: current, status: "interrupted", at });
    this.props.status = "interrupted";
    this.touch(at);
    return true;
  }

  public takeBack(seq: number, at: Date): boolean {
    const current = this.currentStep();
    const before = this.runs().stepBefore(seq);
    if (current?.seq !== seq || before === null) {
      return false;
    }
    const parent =
      current.item?.index === 0 ? this.runs().parentOf(current) : null;
    const removed = parent === null ? [current] : [parent, current];
    for (const step of removed) {
      const events: FlowEventKey[] = [
        { type: "step-start", seq: step.seq },
        ...(step === current
          ? [{ type: "step-result" as const, seq: before.seq }]
          : []),
      ];
      this.props.steps = this.props.steps.filter((one) => one !== step);
      this.#pendingEvents = this.#pendingEvents.filter(
        (event) => !events.some((key) => event.isOf(key)),
      );
      this.#takenBack = [...this.#takenBack, { seq: step.seq, events }];
    }
    this.marks({ step: before, status: "waiting", at });
    this.props.status = "waiting";
    this.touch(at);
    return true;
  }

  private entersStep(input: StepStartInput): GoneOn {
    const { sessionId, at } = input;
    const { step, first } = this.runs().started(input);
    this.added(step, at);
    if (step.items === null || step.items.length > 0) {
      return {
        kind: "next",
        step: first === null ? step : this.added(first, at),
      };
    }
    step.records(this.runs().collected(step), at);
    return this.goesOn({
      current: step,
      status: "success",
      nextSessionId: sessionId,
      at,
    });
  }

  private added(step: StepRunEntity, at: Date): StepRunEntity {
    const { stepId, round, sessionId, seq } = step;
    this.props.steps = [...this.props.steps, step];
    this.record({
      content: { type: "step-start", payload: { stepId, round, sessionId } },
      seq,
      at,
    });
    this.touch(at);
    return step;
  }

  private marks({ step, status, at }: MarkInput): void {
    step.becomes(status, at);
    const parent = this.runs().parentOf(step);
    if (parent?.endedAt === null) {
      parent.becomes(status, at);
    }
  }

  private goesOn({
    current,
    status,
    beyondLimit = false,
    nextSessionId,
    at,
  }: GoOnInput): GoneOn {
    const parent = this.runs().parentOf(current);
    if (parent !== null && !this.path().isHeldOnRoute()) {
      this.ends({ current, status, at });
      const item =
        status === "success"
          ? this.runs().nextItem(current, { sessionId: nextSessionId, at })
          : null;
      if (item !== null) {
        this.props.status = "running";
        return { kind: "next", step: this.added(item, at) };
      }
      parent.records(this.runs().collected(parent), at);
    }
    const play = parent ?? current;
    const routed = this.path().routeOf(play.seq, { status, beyondLimit });
    if (routed.kind === "end") {
      this.finish({ current: play, status, at });
      return { kind: "over", status };
    }
    if (!this.path().isHeldOnRoute()) {
      this.ends({ current: play, status, at });
    }
    if (routed.kind === "stop") {
      this.props.status = "waiting";
      this.touch(at);
      return { kind: "held" };
    }
    const next = this.props.snapshot.steps[routed.index];
    this.props.status = "running";
    return this.entersStep({
      index: routed.index,
      sessionId: next?.kind === "skill" ? nextSessionId : null,
      at,
    });
  }

  private holds(current: StepRunEntity, at: Date): void {
    current.holds(at);
    this.runs().parentOf(current)?.becomes("waiting", at);
    this.props.status = "waiting";
    this.touch(at);
  }

  private ends({ current, status, at }: FinishInput): void {
    current.ends(status, at);
    this.record({
      content: { type: "step-result", payload: { status } },
      seq: current.seq,
      at,
    });
  }

  private finish({ current, status, at }: FinishInput): void {
    this.ends({ current, status, at });
    const parent = this.runs().parentOf(current);
    if (parent?.endedAt === null) {
      parent.records(this.runs().collected(parent), at);
      this.ends({ current: parent, status, at });
    }
    this.props.status = status;
    this.props.endedAt = at;
    this.record({
      content: { type: "finish", payload: { status } },
      seq: null,
      at,
    });
    this.touch(at);
  }

  private record(input: RecordInput): void {
    const last = this.#pendingEvents.at(-1) ?? null;
    this.#pendingEvents = [
      ...this.#pendingEvents,
      FlowEventVO.after(last, input),
    ];
  }
}
