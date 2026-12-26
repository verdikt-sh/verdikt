import { Inject, Injectable } from "@nestjs/common";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type {
  ScriptLog,
  ScriptLogLine,
  ScriptRunAggregate,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import {
  type LogPiece,
  SCRIPT_LOG_LIMITS,
  type ScriptLogBuffer,
  ScriptLogDomainService,
} from "@repo/core/modules/script/domain/services/script-log/script-log.domain-service";

export type LiveRunStatus = "starting" | "running";

export interface LiveRunLines {
  status: LiveRunStatus;
  lines: ScriptLogLine[];
  dropped: number;
  next: number;
}

interface LiveRun {
  status: LiveRunStatus;
  stopped: boolean;
  held: boolean;
  buffer: ScriptLogBuffer;
  wake: PromiseWithResolvers<void>;
  done: PromiseWithResolvers<void>;
}

@Injectable()
export class ScriptWatchService {
  private readonly live = new Map<string, LiveRun>();
  private readonly unwritten = new Map<string, ScriptRunAggregate>();
  private readonly opening = new Map<string, Set<() => void>>();
  private readonly opened = new Map<string, number>();
  private ends = Promise.withResolvers<void>();
  private saves = Promise.withResolvers<void>();

  public constructor(
    private readonly logs: ScriptLogDomainService,
    @Inject(FlowSecretService)
    private readonly secrets: Pick<FlowSecretService, "maskText" | "logCutAt">,
  ) {}

  public begin(key: string): boolean {
    return this.open(key, false);
  }

  public hold(key: string): boolean {
    return this.open(key, true);
  }

  public begun(key: string, signal: AbortSignal): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<void>();
    if (signal.aborted) {
      resolve();
      return promise;
    }
    const waiting = this.opening.get(key) ?? new Set<() => void>();
    const settle = (): void => {
      signal.removeEventListener("abort", settle);
      waiting.delete(settle);
      if (waiting.size === 0 && this.opening.get(key) === waiting) {
        this.opening.delete(key);
      }
      resolve();
    };
    waiting.add(settle);
    this.opening.set(key, waiting);
    signal.addEventListener("abort", settle, { once: true });
    return promise;
  }

  public opens(key: string): number {
    return this.opened.get(key) ?? 0;
  }

  public resume(key: string): void {
    const run = this.live.get(key);
    if (run !== undefined) {
      run.held = false;
    }
  }

  public status(key: string): LiveRunStatus | null {
    return this.live.get(key)?.status ?? null;
  }

  public run(key: string): void {
    const run = this.live.get(key);
    if (run === undefined) {
      return;
    }
    run.status = "running";
    run.buffer = this.buffer();
    this.wake(run);
  }

  public stop(key: string): Promise<void> {
    const run = this.live.get(key);
    if (run === undefined || run.held) {
      return Promise.resolve();
    }
    run.stopped = true;
    return run.done.promise;
  }

  public stopped(key: string): boolean {
    return this.live.get(key)?.stopped ?? false;
  }

  public ended(key: string): Promise<void> {
    const run = this.live.get(key);
    return run === undefined || run.held ? Promise.resolve() : run.done.promise;
  }

  public settled(key: string): Promise<void> {
    return this.live.get(key)?.done.promise ?? Promise.resolve();
  }

  public async underWay(key: string): Promise<void> {
    while (this.status(key) === "starting") {
      await this.changed(key);
    }
  }

  public take(key: string, piece: LogPiece): void {
    const run = this.live.get(key);
    if (run === undefined) {
      return;
    }
    this.logs.take(run.buffer, piece);
    this.wake(run);
  }

  public logSoFar(key: string): { log: ScriptLog; next: number } | null {
    const run = this.live.get(key);
    return run?.status === "running"
      ? { log: this.logs.log(run.buffer), next: run.buffer.next }
      : null;
  }

  public close(key: string): ScriptLog {
    const run = this.live.get(key);
    if (run === undefined) {
      return { lines: [], dropped: 0 };
    }
    this.logs.flush(run.buffer);
    return this.logs.log(run.buffer);
  }

  public end(key: string): void {
    const run = this.live.get(key);
    this.live.delete(key);
    if (run !== undefined) {
      run.wake.resolve();
      run.done.resolve();
    }
    this.ends.resolve();
    this.ends = Promise.withResolvers<void>();
  }

  public anyEnded(): Promise<void> {
    return this.ends.promise;
  }

  public saved(): void {
    this.saves.resolve();
    this.saves = Promise.withResolvers<void>();
  }

  public anySaved(): Promise<void> {
    return this.saves.promise;
  }

  public lines(key: string, cursor: number): LiveRunLines | null {
    const run = this.live.get(key);
    if (run === undefined) {
      return null;
    }
    return {
      status: run.status,
      lines: this.logs.after(run.buffer, cursor),
      dropped: run.buffer.dropped,
      next: run.buffer.next,
    };
  }

  public changed(key: string): Promise<void> {
    return this.live.get(key)?.wake.promise ?? Promise.resolve();
  }

  public keepUnwritten(run: ScriptRunAggregate): void {
    this.unwritten.set(run.id, run);
  }

  public unwrittenOf(key: string): ScriptRunAggregate | null {
    return this.unwritten.get(key) ?? null;
  }

  public written(key: string): void {
    this.unwritten.delete(key);
  }

  private open(key: string, held: boolean): boolean {
    if (this.live.has(key)) {
      return false;
    }
    this.live.set(key, {
      status: "starting",
      stopped: false,
      held,
      buffer: this.buffer(),
      wake: Promise.withResolvers<void>(),
      done: Promise.withResolvers<void>(),
    });
    this.opened.set(key, this.opens(key) + 1);
    const waiting = [...(this.opening.get(key) ?? [])];
    this.opening.delete(key);
    for (const settle of waiting) {
      settle();
    }
    return true;
  }

  private buffer(): ScriptLogBuffer {
    return this.logs.buffer(SCRIPT_LOG_LIMITS, {
      text: (text) => this.secrets.maskText(text),
      cutAt: (text) => this.secrets.logCutAt(text),
    });
  }

  private wake(run: LiveRun): void {
    const woken = run.wake;
    run.wake = Promise.withResolvers<void>();
    woken.resolve();
  }
}
