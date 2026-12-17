import { Inject, Injectable } from "@nestjs/common";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import {
  CLAUDE_AUTH_PORT,
  type ClaudeAuthInput,
  type ClaudeAuthPort,
  type SignInEnd,
  type SignInRun,
} from "@repo/core/modules/claude-account/adapters/claude-auth/claude-auth.port";
import type { SignInChange } from "@repo/core/modules/claude-account/domain/claude-account.types";
import type { SignedInAs } from "@repo/core/modules/claude-account/domain/claude-account/claude-account.aggregate";
import { ClaudeAccountSignInNotRunningException } from "@repo/core/modules/claude-account/domain/claude-account/claude-account.exceptions";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export interface SignInStart {
  auth: ClaudeAuthInput;
  settle: () => Promise<SignInChange>;
  record: (signedIn: SignedInAs) => Promise<void>;
}

export interface WatchSignInOptions {
  signal?: AbortSignal | undefined;
}

interface Run {
  accountId: string;
  settle: () => Promise<SignInChange>;
  record: (signedIn: SignedInAs) => Promise<void>;
  changes: SignInChange[];
  wake: PromiseWithResolvers<void>;
  live: SignInRun | null;
  cancelled: boolean;
  done: PromiseWithResolvers<void>;
}

const ENDS: ReadonlySet<SignInChange["kind"]> = new Set([
  "signed-in",
  "failed",
  "cancelled",
]);

function isEnd(change: SignInChange): boolean {
  return ENDS.has(change.kind);
}

function publish(run: Run, change: SignInChange): void {
  run.changes.push(change);
  const woken = run.wake;
  run.wake = Promise.withResolvers<void>();
  woken.resolve();
}

function endOf(run: Run, end: SignInEnd): SignInChange | null {
  if (run.cancelled) {
    return { kind: "cancelled" };
  }
  if (end.timedOut) {
    return { kind: "failed", reason: "timed-out" };
  }
  return end.exitCode === 0 ? null : { kind: "failed", reason: "exited" };
}

@Injectable()
export class SignInService {
  private readonly runs = new Map<string, Run>();

  public constructor(
    @Inject(CLAUDE_AUTH_PORT) private readonly auth: ClaudeAuthPort,
    private readonly logger: LoggingService,
  ) {}

  public async start({ auth, settle, record }: SignInStart): Promise<void> {
    const previous = this.runs.get(auth.accountId);
    const run: Run = {
      accountId: auth.accountId,
      settle,
      record,
      changes: [],
      wake: Promise.withResolvers<void>(),
      live: null,
      cancelled: false,
      done: Promise.withResolvers<void>(),
    };
    this.runs.set(auth.accountId, run);
    if (previous !== undefined) {
      await this.cancelRun(previous);
    }
    if (this.runs.get(auth.accountId) !== run) {
      this.end(run, { kind: "cancelled" });
      return;
    }
    publish(run, { kind: "started" });
    let live: SignInRun;
    try {
      live = await this.auth.signIn(auth, {
        onLink: ({ url, manualUrl }) => {
          publish(run, { kind: "link", url, manualUrl });
        },
      });
    } catch (error) {
      this.logger.warn("a Claude sign-in could not start", {
        accountId: auth.accountId,
        err: error,
      });
      this.end(run, { kind: "failed", reason: "exited" });
      return;
    }
    this.attach(run, live);
  }

  public isLive(accountId: string): boolean {
    const run = this.runs.get(accountId);
    return run !== undefined && !this.isOver(run);
  }

  public async *watch(
    accountId: string,
    { signal }: WatchSignInOptions,
  ): AsyncGenerator<SignInChange> {
    const run = this.runs.get(accountId);
    if (run === undefined) {
      return;
    }
    const left = leftOf(signal);
    let cursor = Math.max(run.changes.length - 1, 0);
    for (;;) {
      const woken = run.wake.promise;
      for (; cursor < run.changes.length; cursor += 1) {
        const change = run.changes[cursor];
        if (change !== undefined) {
          yield change;
          if (isEnd(change)) {
            return;
          }
        }
      }
      await Promise.race([woken, left]);
      if (signal?.aborted === true) {
        return;
      }
    }
  }

  public enterCode(accountId: string, code: string): void {
    const live = this.liveRunOf(accountId);
    if (live === null) {
      throw new ClaudeAccountSignInNotRunningException(
        "no Claude sign-in is running for this account",
        { metadata: { accountId } },
      );
    }
    live.write(code);
  }

  public async cancel(accountId: string): Promise<void> {
    const run = this.runs.get(accountId);
    if (run !== undefined) {
      await this.cancelRun(run);
    }
  }

  private async cancelRun(run: Run): Promise<void> {
    if (this.isOver(run)) {
      return;
    }
    run.cancelled = true;
    await run.live?.cancel();
    await run.done.promise;
  }

  private attach(run: Run, live: SignInRun): void {
    run.live = live;
    if (run.cancelled) {
      void live.cancel();
    }
    void this.follow(run, live);
  }

  private async follow(run: Run, live: SignInRun): Promise<void> {
    const end = await live.ended;
    const ended = endOf(run, end);
    if (ended !== null) {
      this.end(run, ended);
      return;
    }
    try {
      const settled = await run.settle();
      if (run.cancelled) {
        this.end(run, { kind: "cancelled" });
        return;
      }
      if (settled.kind === "signed-in") {
        await run.record({ email: settled.email, plan: settled.plan });
      }
      this.end(run, settled);
    } catch (error) {
      this.logger.warn("a Claude sign-in could not be finished", {
        accountId: run.accountId,
        err: error,
      });
      this.end(run, { kind: "failed", reason: "not-signed-in" });
    }
  }

  private end(run: Run, change: SignInChange): void {
    publish(run, change);
    run.live = null;
    run.done.resolve();
  }

  private liveRunOf(accountId: string): SignInRun | null {
    const run = this.runs.get(accountId);
    return run === undefined || this.isOver(run) ? null : run.live;
  }

  private isOver(run: Run): boolean {
    const last = run.changes.at(-1);
    return last !== undefined && isEnd(last);
  }
}
