import { Entity } from "@repo/core/libs/ddd/entity.base";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  type StepScriptEnding,
  type StepScriptRunStatus,
  stepScriptRunIdOf,
} from "@repo/core/modules/script/domain/step-script-run/step-script-run.types";

export interface StepScriptDiffLine {
  change: "same" | "added" | "removed";
  before: number | null;
  after: number | null;
  text: string;
}

export interface StepScriptDiff {
  added: number;
  removed: number;
  lines: StepScriptDiffLine[];
}

export interface StepScriptLogLine {
  n: number;
  stream: "out" | "err";
  text: string;
}

export interface StepScriptLog {
  lines: StepScriptLogLine[];
  dropped: number;
}

export interface StepScriptRunProps {
  runId: string;
  seq: number;
  attempt: number;
  script: string;
  status: StepScriptRunStatus;
  ending: StepScriptEnding | null;
  exitCode: number | null;
  signal: string | null;
  pathSeen: string | null;
  missingCommand: string | null;
  log: StepScriptLog;
  diff: StepScriptDiff | null;
  startedAt: Date;
  endedAt: Date | null;
}

export interface OpenStepScriptRunInput {
  runId: string;
  seq: number;
  attempt: number;
  script: string;
  at: Date;
}

export interface EndStepScriptRunInput {
  ending: StepScriptEnding;
  exitCode: number | null;
  signal: string | null;
  pathSeen: string | null;
  missingCommand: string | null;
  log: StepScriptLog;
  diff: StepScriptDiff | null;
  at: Date;
}

export class StepScriptRunAggregate extends Entity<StepScriptRunProps> {
  public static open({
    at,
    ...step
  }: OpenStepScriptRunInput): StepScriptRunAggregate {
    return new StepScriptRunAggregate({
      id: stepScriptRunIdOf(step),
      props: {
        ...step,
        status: "running",
        ending: null,
        exitCode: null,
        signal: null,
        pathSeen: null,
        missingCommand: null,
        log: { lines: [], dropped: 0 },
        diff: null,
        startedAt: at,
        endedAt: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get runId(): string {
    return this.props.runId;
  }

  public get seq(): number {
    return this.props.seq;
  }

  public get attempt(): number {
    return this.props.attempt;
  }

  public get script(): string {
    return this.props.script;
  }

  public get status(): StepScriptRunStatus {
    return this.props.status;
  }

  public wasCutShort(): boolean {
    return this.ending === "stopped" || this.ending === "interrupted";
  }

  public result(): "success" | "failed" | "error" {
    if (this.props.status === "success") {
      return "success";
    }
    return this.props.ending === "code" && this.props.exitCode !== null
      ? "failed"
      : "error";
  }

  public get ending(): StepScriptEnding | null {
    return this.props.ending;
  }

  public get exitCode(): number | null {
    return this.props.exitCode;
  }

  public get signal(): string | null {
    return this.props.signal;
  }

  public get pathSeen(): string | null {
    return this.props.pathSeen;
  }

  public get missingCommand(): string | null {
    return this.props.missingCommand;
  }

  public get log(): StepScriptLog {
    return this.props.log;
  }

  public get diff(): StepScriptDiff | null {
    return this.props.diff;
  }

  public get startedAt(): Date {
    return this.props.startedAt;
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
  }

  public progresses({ log, at }: { log: StepScriptLog; at: Date }): void {
    if (this.props.status !== "running") {
      return;
    }
    this.props.log = log;
    this.touch(at);
  }

  public interrupt({ log, at }: { log: StepScriptLog; at: Date }): void {
    this.end({
      ending: "interrupted",
      exitCode: null,
      signal: null,
      pathSeen: null,
      missingCommand: null,
      diff: null,
      log,
      at,
    });
  }

  public end({
    ending,
    exitCode,
    signal,
    pathSeen,
    missingCommand,
    log,
    diff,
    at,
  }: EndStepScriptRunInput): void {
    if (this.props.status !== "running") {
      throw new ArgumentInvalidException(
        `the step script run ${this.id} has already ended`,
      );
    }
    this.props.status =
      ending === "budget" || (ending === "code" && exitCode === 0)
        ? "success"
        : "failed";
    this.props.ending = ending;
    this.props.exitCode = exitCode;
    this.props.signal = signal;
    this.props.pathSeen = pathSeen;
    this.props.missingCommand = missingCommand;
    this.props.log = log;
    this.props.diff = diff;
    this.props.endedAt = at;
    this.touch(at);
  }
}
