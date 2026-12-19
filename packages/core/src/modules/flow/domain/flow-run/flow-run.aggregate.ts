import { Entity } from "@repo/core/libs/ddd/entity.base";
import { ArgumentOutOfRangeException } from "@repo/core/libs/exceptions/exception";
import {
  type FlowEventKey,
  FlowEventVO,
} from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import type {
  AdvanceInput,
  Entered,
  EnterInput,
  FinishInput,
  GoneOn,
  GoOnInput,
  OneMoreRoundInput,
  OutputInput,
  OutputsByStep,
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
import {
  type FlowRef,
  type FlowSnapshot,
  type FlowSource,
  OVER_RUN_STATUSES,
  type RunStatus,
  type StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FlowRunProps {
  taskId: string;
  ref: FlowRef;
  source: FlowSource | null;
  snapshot: FlowSnapshot;
  status: RunStatus;
  steps: StepRunEntity[];
  startedAt: Date;
  endedAt: Date | null;
}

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
    run.startStep({ index: 0, sessionId: input.sessionId, at: input.at });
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

  public stepOf(sessionId: string): StepRunEntity | null {
    return (
      this.props.steps.find((step) => step.sessionId === sessionId) ?? null
    );
  }

  public sessionIds(): string[] {
    return this.props.steps.flatMap(({ sessionId }) =>
      sessionId === null ? [] : [sessionId],
    );
  }

  public stepAt(seq: number): StepRunEntity | null {
    return this.props.steps.find((step) => step.seq === seq) ?? null;
  }

  public outputsById(): OutputsByStep {
    return this.outputsBefore(Number.POSITIVE_INFINITY);
  }

  public outputsBefore(seq: number): OutputsByStep {
    return Object.fromEntries(
      this.props.steps
        .filter((step) => step.seq < seq)
        .map((step) => [step.stepId, { outputs: step.outputs }]),
    );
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
    const routed = this.path().routeOf(fromSeq);
    if (routed.kind === "end") {
      return null;
    }
    if (this.path().missingOf(fromSeq).length > 0) {
      this.holds(current, at);
      return null;
    }
    const gone = this.goesOn({
      current,
      status: "success",
      routed,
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
    return this.goesOn({
      current,
      status,
      routed: this.path().routeOf(seq, { status }),
      nextSessionId,
      at,
    });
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
    if (routed.kind === "end" && (step.transition === "waits" || marker)) {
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
    current.becomes("waiting", at);
    this.props.status = "waiting";
    this.touch(at);
    return true;
  }

  public targetAt(seq: number): StepTarget | null {
    const step = this.stepAt(seq);
    if (step === null) {
      return null;
    }
    return step.sessionId === null
      ? { kind: "step", runId: this.id, seq }
      : { kind: "session", sessionId: step.sessionId };
  }

  public heldFor(seq: number): string[] {
    return this.stepAt(seq)?.isHeld() === true
      ? this.path().missingOf(seq)
      : [];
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
      routed: this.path().routeOf(seq),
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
      routed: this.path().routeOf(seq, { status, beyondLimit: true }),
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
    current.becomes("running", at);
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
    current.becomes("interrupted", at);
    this.props.status = "interrupted";
    this.touch(at);
    return true;
  }

  public takeBack(seq: number, at: Date): boolean {
    const current = this.currentStep();
    const before = this.stepAt(seq - 1);
    if (current?.seq !== seq || before === null) {
      return false;
    }
    const events: FlowEventKey[] = [
      { type: "step-start", seq },
      { type: "step-result", seq: seq - 1 },
    ];
    this.props.steps = this.props.steps.filter((step) => step !== current);
    this.#pendingEvents = this.#pendingEvents.filter(
      (event) => !events.some((key) => event.isOf(key)),
    );
    this.#takenBack = [...this.#takenBack, { seq, events }];
    before.becomes("waiting", at);
    this.props.status = "waiting";
    this.touch(at);
    return true;
  }

  private startStep({ index, sessionId, at }: StepStartInput): StepRunEntity {
    const stepId = this.props.snapshot.steps[index]?.id ?? null;
    if (stepId === null) {
      throw new ArgumentOutOfRangeException(
        "a flow run starts no step its flow does not have",
        { metadata: { runId: this.id, index } },
      );
    }
    const last = this.currentStep();
    const seq = last === null ? 0 : last.seq + 1;
    const round = this.path().roundOf(stepId);
    const step = StepRunEntity.start({
      runId: this.id,
      seq,
      stepId,
      round,
      sessionId,
      at,
    });
    this.props.steps = [...this.props.steps, step];
    this.record({
      content: { type: "step-start", payload: { stepId, round, sessionId } },
      seq,
      at,
    });
    this.touch(at);
    return step;
  }

  private goesOn({
    current,
    status,
    routed,
    nextSessionId,
    at,
  }: GoOnInput): GoneOn {
    if (routed.kind === "end") {
      this.finish({ current, status, at });
      return { kind: "over", status };
    }
    if (!this.path().isHeldOnRoute()) {
      this.ends({ current, status, at });
    }
    if (routed.kind === "stop") {
      this.props.status = "waiting";
      this.touch(at);
      return { kind: "held" };
    }
    const next = this.props.snapshot.steps[routed.index];
    this.props.status = "running";
    const step = this.startStep({
      index: routed.index,
      sessionId: next?.kind === "skill" ? nextSessionId : null,
      at,
    });
    return { kind: "next", step };
  }

  private holds(current: StepRunEntity, at: Date): void {
    current.holds(at);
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
