import { Entity } from "@repo/core/libs/ddd/entity.base";
import { ScriptRunFailedEvent } from "@repo/core/modules/script/domain/script-run/script-run-failed.event";
import type { ScriptName } from "@repo/core/modules/script/domain/script-run/script-run.types";

export const SCRIPT_FAILURES = [
  "exit",
  "signal",
  "spawn",
  "prepare",
  "unreadable",
  "interrupted",
  "stopped",
] as const;

export type ScriptFailure = (typeof SCRIPT_FAILURES)[number];

export type ScriptRunStatus =
  | "waiting"
  | "declined"
  | "running"
  | "passed"
  | "failed"
  | "absent";

export interface ScriptLogLine {
  n: number;
  stream: "out" | "err";
  text: string;
}

export interface ScriptLog {
  lines: ScriptLogLine[];
  dropped: number;
}

export interface ScriptRunProps {
  taskId: string;
  script: ScriptName;
  status: ScriptRunStatus;
  failure: ScriptFailure | null;
  exitCode: number | null;
  signal: string | null;
  fingerprint: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
  pathSeen: string | null;
  log: ScriptLog | null;
}

export interface FailScriptRunInput {
  failure: ScriptFailure;
  exitCode?: number | null;
  signal?: string | null;
  pathSeen?: string | null;
  log?: ScriptLog | null;
  at: Date;
}

export function isScriptFailure(value: string): value is ScriptFailure {
  return SCRIPT_FAILURES.some((failure) => failure === value);
}

export function scriptRunIdOf(taskId: string, script: ScriptName): string {
  return `${taskId}:${script}`;
}

export class ScriptRunAggregate extends Entity<ScriptRunProps> {
  public static open({
    taskId,
    script,
    at,
  }: {
    taskId: string;
    script: ScriptName;
    at: Date;
  }): ScriptRunAggregate {
    return new ScriptRunAggregate({
      id: scriptRunIdOf(taskId, script),
      props: {
        taskId,
        script,
        status: "waiting",
        failure: null,
        exitCode: null,
        signal: null,
        fingerprint: null,
        startedAt: null,
        endedAt: null,
        pathSeen: null,
        log: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get script(): ScriptName {
    return this.props.script;
  }

  public get status(): ScriptRunStatus {
    return this.props.status;
  }

  public get failure(): ScriptFailure | null {
    return this.props.failure;
  }

  public get exitCode(): number | null {
    return this.props.exitCode;
  }

  public get signal(): string | null {
    return this.props.signal;
  }

  public get fingerprint(): string | null {
    return this.props.fingerprint;
  }

  public get startedAt(): Date | null {
    return this.props.startedAt;
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
  }

  public get pathSeen(): string | null {
    return this.props.pathSeen;
  }

  public get log(): ScriptLog | null {
    return this.props.log;
  }

  public wait(at: Date): void {
    this.reset("waiting", at);
  }

  public decline(at: Date): void {
    this.reset("declined", at);
  }

  public miss(at: Date): void {
    this.reset("absent", at);
  }

  public start({ fingerprint, at }: { fingerprint: string; at: Date }): void {
    this.reset("running", at);
    this.props.fingerprint = fingerprint;
    this.props.startedAt = at;
  }

  public progresses({ log, at }: { log: ScriptLog; at: Date }): void {
    if (this.props.status !== "running") {
      return;
    }
    this.props.log = log;
    this.touch(at);
  }

  public pass({ log, at }: { log: ScriptLog; at: Date }): void {
    this.props.status = "passed";
    this.props.exitCode = 0;
    this.props.endedAt = at;
    this.props.log = log;
    this.touch(at);
  }

  public fail({
    failure,
    exitCode = null,
    signal = null,
    pathSeen = null,
    log = null,
    at,
  }: FailScriptRunInput): void {
    if (this.props.status !== "running") {
      this.reset("failed", at);
    }
    this.props.status = "failed";
    this.props.failure = failure;
    this.props.exitCode = exitCode;
    this.props.signal = signal;
    this.props.pathSeen = pathSeen;
    this.props.endedAt = at;
    this.props.log = log;
    this.touch(at);
  }

  public failureToTell(): ScriptRunFailedEvent | null {
    const { taskId, script, status, failure, exitCode, signal } = this.props;
    return status !== "failed" ||
      failure === null ||
      failure === "stopped" ||
      failure === "interrupted"
      ? null
      : new ScriptRunFailedEvent({ taskId, script, failure, exitCode, signal });
  }

  private reset(status: ScriptRunStatus, at: Date): void {
    this.props.status = status;
    this.props.failure = null;
    this.props.exitCode = null;
    this.props.signal = null;
    this.props.fingerprint = null;
    this.props.startedAt = null;
    this.props.endedAt = null;
    this.props.pathSeen = null;
    this.props.log = null;
    this.touch(at);
  }
}
