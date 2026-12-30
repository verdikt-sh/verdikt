import { Entity } from "@repo/core/libs/ddd/entity.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type {
  ToolCallEnd,
  ToolCallEnding,
  ToolCaller,
  ToolCallLog,
  ToolCallOutput,
  ToolCallStatus,
  KeptGiven,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export interface ToolCallProps {
  root: string;
  tool: string;
  fingerprint: string;
  orgId: string | null;
  caller: ToolCaller;
  runsIn: string | null;
  given: KeptGiven;
  status: ToolCallStatus;
  ending: ToolCallEnding | null;
  exitCode: number | null;
  failure: string | null;
  outputs: ToolCallOutput[] | null;
  log: ToolCallLog;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface OpenToolCallInput {
  id: string;
  root: string;
  tool: string;
  fingerprint: string;
  orgId: string | null;
  caller: ToolCaller;
  runsIn: string | null;
  given: KeptGiven;
  at: Date;
}

const INTERRUPTED = "Verdikt was closed before it ended.";

export class ToolCallAggregate extends Entity<ToolCallProps> {
  public static open({
    id,
    at,
    ...call
  }: OpenToolCallInput): ToolCallAggregate {
    return new ToolCallAggregate({
      id,
      props: {
        ...call,
        status: "waiting",
        ending: null,
        exitCode: null,
        failure: null,
        outputs: null,
        log: { lines: [], dropped: 0 },
        startedAt: null,
        endedAt: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get root(): string {
    return this.props.root;
  }

  public get tool(): string {
    return this.props.tool;
  }

  public get fingerprint(): string {
    return this.props.fingerprint;
  }

  public get orgId(): string | null {
    return this.props.orgId;
  }

  public get runsIn(): string | null {
    return this.props.runsIn;
  }

  public get caller(): ToolCaller {
    return this.props.caller;
  }

  public get given(): KeptGiven {
    return this.props.given;
  }

  public get status(): ToolCallStatus {
    return this.props.status;
  }

  public get ending(): ToolCallEnding | null {
    return this.props.ending;
  }

  public get exitCode(): number | null {
    return this.props.exitCode;
  }

  public get failure(): string | null {
    return this.props.failure;
  }

  public get outputs(): ToolCallOutput[] | null {
    return this.props.outputs;
  }

  public get log(): ToolCallLog {
    return this.props.log;
  }

  public get startedAt(): Date | null {
    return this.props.startedAt;
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
  }

  public mayHaveRun(): boolean {
    return this.props.startedAt !== null || this.props.status !== "refused";
  }

  public start({ fingerprint, at }: { fingerprint: string; at: Date }): void {
    if (this.props.status !== "waiting") {
      throw new ArgumentInvalidException(
        `the tool call ${this.id} has already started`,
      );
    }
    this.props.status = "running";
    this.props.fingerprint = fingerprint;
    this.props.startedAt = at;
    this.touch(at);
  }

  public end({
    ending,
    exitCode,
    failure,
    outputs,
    log,
    at,
  }: ToolCallEnd & { log: ToolCallLog; at: Date }): void {
    if (this.props.endedAt !== null) {
      throw new ArgumentInvalidException(
        `the tool call ${this.id} has already ended`,
      );
    }
    this.props.status = this.endedStatus(ending, failure);
    this.props.ending = ending;
    this.props.exitCode = exitCode;
    this.props.failure = failure;
    this.props.outputs = outputs;
    this.props.log = log;
    this.props.endedAt = at;
    this.touch(at);
  }

  public interrupt({ log, at }: { log: ToolCallLog; at: Date }): void {
    this.end({
      ending: "interrupted",
      exitCode: null,
      failure: INTERRUPTED,
      outputs: null,
      log,
      at,
    });
  }

  private endedStatus(
    ending: ToolCallEnding,
    failure: string | null,
  ): ToolCallStatus {
    if (ending === "refused") {
      return "refused";
    }
    return ending === "code" && failure === null ? "passed" : "failed";
  }
}
