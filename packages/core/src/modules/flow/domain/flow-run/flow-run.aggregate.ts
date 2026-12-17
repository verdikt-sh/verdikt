import { Entity } from "@repo/core/libs/ddd/entity.base";
import { ArgumentOutOfRangeException } from "@repo/core/libs/exceptions/exception";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  type FlowEventContent,
  type FlowEventKey,
  FlowEventVO,
} from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  type FlowRef,
  type FlowSnapshot,
  type FlowSource,
  OVER_RUN_STATUSES,
  type RunStatus,
  type SnapshotStep,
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
  sessionId: string;
  ref: FlowRef;
  source: FlowSource | null;
  snapshot: FlowSnapshot;
  at: Date;
}

export interface AdvanceInput {
  fromSeq: number;
  nextSessionId: string;
  at: Date;
}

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
  sessionId: string;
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

  public stepAt(seq: number): StepRunEntity | null {
    return this.props.steps.find((step) => step.seq === seq) ?? null;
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
    current.ends("success", at);
    this.record({
      content: { type: "step-result", payload: { status: "success" } },
      seq: fromSeq,
      at,
    });
    this.props.status = "running";
    return this.startStep({ seq: fromSeq + 1, sessionId: nextSessionId, at });
  }

  public replyEnded({ seq, marker, at }: ReplyEndInput): boolean {
    const current = this.currentStep();
    const step = this.snapshotStep(seq);
    if (current?.seq !== seq || step === null || this.isOver()) {
      return false;
    }
    if (this.isOnLastStep(seq) && (step.transition === "waits" || marker)) {
      current.ends("success", at);
      this.record({
        content: { type: "step-result", payload: { status: "success" } },
        seq,
        at,
      });
      this.props.status = "success";
      this.props.endedAt = at;
      this.record({
        content: { type: "finish", payload: { status: "success" } },
        seq: null,
        at,
      });
      this.touch(at);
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
