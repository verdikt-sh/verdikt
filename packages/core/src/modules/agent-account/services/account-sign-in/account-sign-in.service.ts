import { Injectable } from "@nestjs/common";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import {
  type SignInEnd,
  type SignInRun,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import { AgentAccountSignInNotRunningException } from "@repo/core/modules/agent-account/domain/agent-account.exceptions";
import type {
  AddingAccount,
  ListedAccount,
  SignInChange,
} from "@repo/core/modules/agent-account/domain/agent-account.types";
import { AccountChangesService } from "@repo/core/modules/agent-account/services/account-changes/account-changes.service";
import { AccountProvidersService } from "@repo/core/modules/agent-account/services/account-providers/account-providers.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export interface SignInOutcome {
  settle(): Promise<SignInChange>;
  dropped(): Promise<void>;
}

export interface WatchSignInOptions {
  signal?: AbortSignal | undefined;
}

interface Run {
  accountId: string;
  provider: AgentName;
  outcome: SignInOutcome;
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

function isOver(run: Run): boolean {
  const last = run.changes.at(-1);
  return last !== undefined && isEnd(last);
}

function publish(run: Run, change: SignInChange): void {
  run.changes.push(change);
  const woken = run.wake;
  run.wake = Promise.withResolvers<void>();
  woken.resolve();
}

function isCancelled(run: Run): boolean {
  return run.cancelled;
}

function attach(run: Run, live: SignInRun): void {
  run.live = live;
  if (run.cancelled) {
    void live.cancel();
  }
}

function close(run: Run, change: SignInChange): void {
  run.live = null;
  publish(run, change);
  run.done.resolve();
}

function endOf(run: Run, end: SignInEnd): SignInChange | null {
  if (run.cancelled) {
    return { kind: "cancelled" };
  }
  if (end.timedOut) {
    return { kind: "failed", reason: "timed-out", email: null };
  }
  return end.exitCode === 0
    ? null
    : { kind: "failed", reason: "exited", email: null };
}

@Injectable()
export class AccountSignInService {
  private readonly runs = new Map<string, Run>();

  public constructor(
    private readonly providers: AccountProvidersService,
    private readonly changes: AccountChangesService,
    private readonly logger: LoggingService,
  ) {}

  public async start(
    account: Pick<ListedAccount, "id" | "own" | "provider">,
    outcome: SignInOutcome,
  ): Promise<void> {
    const { id, own, provider } = account;
    const previous = this.runs.get(id);
    const run: Run = {
      accountId: id,
      provider,
      outcome,
      changes: [],
      wake: Promise.withResolvers<void>(),
      live: null,
      cancelled: false,
      done: Promise.withResolvers<void>(),
    };
    this.runs.set(id, run);
    if (previous !== undefined) {
      await this.cancelRun(previous);
    }
    if (this.runs.get(id) !== run || isCancelled(run)) {
      await this.end(run, { kind: "cancelled" });
      return;
    }
    publish(run, { kind: "started" });
    this.changes.changed();
    let live: SignInRun;
    try {
      live = await this.providers.of(provider).signIn(
        { id, own },
        {
          onLink: (link) => {
            if (!isOver(run)) {
              publish(run, { kind: "link", ...link });
            }
          },
        },
      );
    } catch (error) {
      this.logger.warn("the sign-in of an agent account could not start", {
        accountId: id,
        err: error,
      });
      await this.end(run, { kind: "failed", reason: "exited", email: null });
      return;
    }
    attach(run, live);
    void this.follow(run, live);
  }

  public live(): AddingAccount[] {
    return [...this.runs.values()]
      .filter((run) => !isOver(run))
      .map(({ accountId, provider }) => ({ accountId, provider }));
  }

  public isLive(accountId: string): boolean {
    const run = this.runs.get(accountId);
    return run !== undefined && !isOver(run);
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
      for (const change of run.changes.slice(cursor)) {
        cursor += 1;
        yield change;
        if (isEnd(change)) {
          return;
        }
      }
      await Promise.race([woken, left]);
      if (signal?.aborted === true) {
        return;
      }
    }
  }

  public enterCode(accountId: string, code: string): void {
    const run = this.runs.get(accountId);
    const live = run === undefined || isOver(run) ? null : run.live;
    if (live === null) {
      throw new AgentAccountSignInNotRunningException(
        "no sign-in is running for this agent account",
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
    if (isOver(run)) {
      return;
    }
    run.cancelled = true;
    await run.live?.cancel();
    await run.done.promise;
  }

  private async follow(run: Run, live: SignInRun): Promise<void> {
    const ended = endOf(run, await live.ended);
    if (ended !== null) {
      if (ended.kind === "failed") {
        this.logger.warn("the sign-in of an agent account failed", {
          accountId: run.accountId,
          provider: run.provider,
          reason: ended.reason,
        });
      }
      await this.end(run, ended);
      return;
    }
    try {
      await this.end(run, await run.outcome.settle());
    } catch (error) {
      this.logger.warn("the sign-in of an agent account could not finish", {
        accountId: run.accountId,
        err: error,
      });
      await this.end(run, {
        kind: "failed",
        reason: "not-signed-in",
        email: null,
      });
    }
  }

  private async end(run: Run, change: SignInChange): Promise<void> {
    if (change.kind !== "signed-in") {
      await run.outcome.dropped().catch((error: unknown) => {
        this.logger.warn("the sign-in of an agent account left its folder", {
          accountId: run.accountId,
          err: error,
        });
      });
    }
    close(run, change);
    this.changes.changed();
  }
}
