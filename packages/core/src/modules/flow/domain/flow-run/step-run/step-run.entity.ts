import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { PlayedStep } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type {
  Answerer,
  ItemValue,
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export type StepOutputs = Readonly<Record<string, string>>;

export interface StepOutput {
  key: string;
  value: string;
}

export interface RecordedAnswer extends Answerer {
  at: Date;
}

export interface StepItem {
  index: number;
  value: ItemValue;
}

export interface KeptItem {
  index: number;
  value: ItemValue;
  from: string;
  outputs: StepOutputs;
  startedAt: Date;
  endedAt: Date;
}

export interface StepRunProps {
  seq: number;
  stepId: string;
  round: number;
  parentSeq: number | null;
  items: readonly ItemValue[] | null;
  item: StepItem | null;
  args: string | null;
  sessionId: string | null;
  status: RunStatus;
  outputs: StepOutputs;
  answer: RecordedAnswer | null;
  notifyFailedAt: Date | null;
  startedAt: Date;
  endedAt: Date | null;
  keptFrom: string | null;
  budgetReachedAt: Date | null;
  failure: string | null;
  startCommit: string | null;
}

export interface StartStepRunInput {
  runId: string;
  seq: number;
  stepId: string;
  round: number;
  sessionId: string | null;
  args: string | null;
  at: Date;
}

export interface ItemRunInput {
  runId: string;
  index: number;
  sessionId: string | null;
  kept: KeptItem | null;
  at: Date;
}

export class StepRunEntity extends Entity<StepRunProps> {
  public static start(
    input: StartStepRunInput & {
      items: readonly ItemValue[] | null;
      suspended: boolean;
    },
  ): StepRunEntity {
    const step = StepRunEntity.started(input, {
      parentSeq: null,
      items: input.items,
      item: null,
    });
    if (input.suspended) {
      step.props.status = "suspended";
    }
    return step;
  }

  public keptIn(runId: string): StepRunEntity {
    return new StepRunEntity({
      id: StepRunEntity.idOf(runId, this.props.seq),
      props: {
        ...this.props,
        sessionId: null,
        notifyFailedAt: null,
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
        startedAt: input.at,
        endedAt: null,
        keptFrom: null,
        budgetReachedAt: null,
        failure: null,
        startCommit: null,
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

  public get startedAt(): Date {
    return this.props.startedAt;
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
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
    this.touch(at);
  }

  public played(): PlayedStep {
    const { stepId, seq, round, parentSeq, status, outputs, endedAt } =
      this.props;
    return {
      stepId,
      seq,
      round,
      parentSeq,
      status,
      outputs,
      ended: endedAt !== null,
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

  public reruns(sessionId: string | null, at: Date): void {
    this.props.sessionId = sessionId;
    this.props.failure = null;
    this.becomes("running", at);
  }

  public startsNoSession(at: Date): void {
    this.props.sessionId = null;
    this.touch(at);
  }

  public suspendsAgain(at: Date): void {
    this.props.sessionId = null;
    this.becomes("suspended", at);
  }

  public ends(status: RunStatus, at: Date): void {
    this.props.status = status;
    this.props.endedAt = at;
    this.touch(at);
  }
}
