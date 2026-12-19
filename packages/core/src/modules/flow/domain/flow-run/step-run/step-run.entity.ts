import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { PlayedStep } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";

export type StepOutputs = Readonly<Record<string, string>>;

export interface StepOutput {
  key: string;
  value: string;
}

export interface StepRunProps {
  seq: number;
  stepId: string;
  round: number;
  parentSeq: number | null;
  sessionId: string | null;
  status: RunStatus;
  outputs: StepOutputs;
  startedAt: Date;
  endedAt: Date | null;
}

export interface StartStepRunInput {
  runId: string;
  seq: number;
  stepId: string;
  round: number;
  sessionId: string | null;
  at: Date;
}

export class StepRunEntity extends Entity<StepRunProps> {
  public static start(input: StartStepRunInput): StepRunEntity {
    return new StepRunEntity({
      id: StepRunEntity.idOf(input.runId, input.seq),
      props: {
        seq: input.seq,
        stepId: input.stepId,
        round: input.round,
        parentSeq: null,
        sessionId: input.sessionId,
        status: "running",
        outputs: {},
        startedAt: input.at,
        endedAt: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public static idOf(runId: string, seq: number): string {
    return `${runId}/${String(seq)}`;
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

  public get sessionId(): string | null {
    return this.props.sessionId;
  }

  public get status(): RunStatus {
    return this.props.status;
  }

  public get outputs(): StepOutputs {
    return this.props.outputs;
  }

  public get startedAt(): Date {
    return this.props.startedAt;
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
  }

  public isIn(status: RunStatus): boolean {
    return this.props.status === status;
  }

  public becomes(status: RunStatus, at: Date): void {
    this.props.status = status;
    this.props.endedAt = null;
    this.touch(at);
  }

  public played(): PlayedStep {
    const { stepId, seq, round, status, outputs, endedAt } = this.props;
    return { stepId, seq, round, status, outputs, ended: endedAt !== null };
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

  public adds({ key, value }: StepOutput, at: Date): void {
    this.props.outputs = { ...this.props.outputs, [key]: value };
    this.touch(at);
  }

  public reruns(sessionId: string | null, at: Date): void {
    this.props.sessionId = sessionId;
    this.becomes("running", at);
  }

  public ends(status: RunStatus, at: Date): void {
    this.props.status = status;
    this.props.endedAt = at;
    this.touch(at);
  }
}
