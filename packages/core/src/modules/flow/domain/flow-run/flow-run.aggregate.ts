import { Entity } from "@repo/core/libs/ddd/entity.base";
import { ArgumentOutOfRangeException } from "@repo/core/libs/exceptions/exception";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  type FlowEventContent,
  type FlowEventKey,
  FlowEventVO,
} from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import type {
  Entered,
  EnterInput,
  OutputInput,
  RerunInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-run-output.types";
import {
  type StepOutputs,
  StepRunEntity,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  type FlowRef,
  type FlowSnapshot,
  type FlowSource,
  OVER_RUN_STATUSES,
  type RunStatus,
  type SnapshotStep,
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

export interface StartFlowRunInput {
  id: string;
  taskId: string;
  sessionId: string | null;
  ref: FlowRef;
  source: FlowSource | null;
  snapshot: FlowSnapshot;
  at: Date;
}

export interface AdvanceInput {
  fromSeq: number;
  nextSessionId: string | null;
  at: Date;
}

export interface ScriptEndInput {
  seq: number;
  status: "success" | "failed";
  nextSessionId: string | null;
  outputs: StepOutputs;
  at: Date;
}

export type OutputsByStep = Record<string, { outputs: StepOutputs }>;

export type ScriptEnd =
  | { kind: "ignored" }
  | { kind: "held" }
  | { kind: "over"; status: RunStatus }
  | { kind: "next"; step: StepRunEntity };

export interface ReplyEndInput {
  seq: number;
  marker: boolean;
  at: Date;
}

export interface WorkStartInput {
  seq: number;
  at: Date;
}

interface StepStartInput {
  seq: number;
  sessionId: string | null;
  at: Date;
}

interface FinishInput {
  current: StepRunEntity;
  status: "success" | "failed";
  at: Date;
}

interface RecordInput {
  content: FlowEventContent;
  seq: number | null;
  at: Date;
}

export interface TakenBackStep {
  seq: number;
  events: readonly FlowEventKey[];
}

const MILLISECOND_PREFIX = 13;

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
    run.startStep({ seq: 0, sessionId: input.sessionId, at: input.at });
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

  public snapshotStep(seq: number): SnapshotStep | null {
    return this.props.snapshot.steps[seq] ?? null;
  }

  public isOnLastStep(seq: number): boolean {
    return seq >= this.props.snapshot.steps.length - 1;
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
      this.isOnLastStep(fromSeq) ||
      this.isOver()
    ) {
      return null;
    }
    if (this.missingOf(fromSeq).length > 0) {
      this.holds(current, at);
      return null;
    }
    current.ends("success", at);
    this.record({
      content: { type: "step-result", payload: { status: "success" } },
      seq: fromSeq,
      at,
    });
    this.props.status = "running";
    return this.startStep({ seq: fromSeq + 1, sessionId: nextSessionId, at });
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
      this.snapshotStep(seq)?.kind !== "script" ||
      !current.isIn("running") ||
      this.isOver()
    ) {
      return { kind: "ignored" };
    }
    current.records(outputs, at);
    if (status === "success" && this.missingOf(seq).length > 0) {
      this.holds(current, at);
      return { kind: "held" };
    }
    if (status === "success" && !this.isOnLastStep(seq)) {
      const step = this.advance({ fromSeq: seq, nextSessionId, at });
      return step === null ? { kind: "ignored" } : { kind: "next", step };
    }
    this.finish({ current, status, at });
    return { kind: "over", status };
  }

  public replyEnded({ seq, marker, at }: ReplyEndInput): boolean {
    const current = this.currentStep();
    const step = this.snapshotStep(seq);
    if (current?.seq !== seq || step === null || this.isOver()) {
      return false;
    }
    if (this.isOnLastStep(seq) && (step.transition === "waits" || marker)) {
      if (this.missingOf(seq).length > 0) {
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

  public missingOf(seq: number): string[] {
    const recorded = this.stepAt(seq)?.outputs ?? {};
    return (this.snapshotStep(seq)?.outputs ?? []).flatMap(
      ({ key, required }) =>
        required && !Object.hasOwn(recorded, key) ? [key] : [],
    );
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
    return this.stepAt(seq)?.isHeld() === true ? this.missingOf(seq) : [];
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
      !this.missingOf(seq).includes(output.key) ||
      !this.recordOutput({ seq, output, at })
    ) {
      return { kind: "ignored" };
    }
    if (this.missingOf(seq).length > 0) {
      return { kind: "recorded" };
    }
    if (this.isOnLastStep(seq)) {
      this.finish({ current, status: "success", at });
      return { kind: "over", status: "success" };
    }
    const step = this.advance({ fromSeq: seq, nextSessionId, at });
    return step === null ? { kind: "recorded" } : { kind: "next", step };
  }

  public rerun({ seq, sessionId, at }: RerunInput): StepRunEntity | null {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      !current.isHeld() ||
      this.missingOf(seq).length === 0 ||
      this.isOver()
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
    if (this.snapshotStep(current.seq)?.kind === "script") {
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

  private startStep({ seq, sessionId, at }: StepStartInput): StepRunEntity {
    const stepId = this.snapshotStep(seq)?.id ?? null;
    if (stepId === null) {
      throw new ArgumentOutOfRangeException(
        "a flow run starts no step its flow does not have",
        { metadata: { runId: this.id, seq } },
      );
    }
    const step = StepRunEntity.start({
      runId: this.id,
      seq,
      stepId,
      sessionId,
      at,
    });
    this.props.steps = [...this.props.steps, step];
    this.record({
      content: { type: "step-start", payload: { stepId, round: 0, sessionId } },
      seq,
      at,
    });
    this.touch(at);
    return step;
  }

  private holds(current: StepRunEntity, at: Date): void {
    current.holds(at);
    this.props.status = "waiting";
    this.touch(at);
  }

  private finish({ current, status, at }: FinishInput): void {
    current.ends(status, at);
    this.record({
      content: { type: "step-result", payload: { status } },
      seq: current.seq,
      at,
    });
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
    this.#pendingEvents = [
      ...this.#pendingEvents,
      new FlowEventVO({ ...input, id: this.nextEventId(input.at) }),
    ];
  }

  private nextEventId(at: Date): string {
    const last = this.#pendingEvents.at(-1)?.id ?? "";
    let id = uuidV7(at);
    while (
      id <= last &&
      id.slice(0, MILLISECOND_PREFIX) === last.slice(0, MILLISECOND_PREFIX)
    ) {
      id = uuidV7(at);
    }
    return id;
  }
}
