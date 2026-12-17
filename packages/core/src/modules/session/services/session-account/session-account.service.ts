import { Injectable } from "@nestjs/common";
import {
  ClaudeAccountService,
  type ResolvedAccount,
} from "@repo/core/modules/claude-account/claude-account.service";

export interface AccountOfStart {
  id: string;
  taskId: string;
}

@Injectable()
export class SessionAccountService {
  private readonly pending = new Map<string, ResolvedAccount>();
  private readonly running = new Map<string, ResolvedAccount>();

  public constructor(private readonly accounts: ClaudeAccountService) {}

  public async starting({
    id,
    taskId,
  }: AccountOfStart): Promise<Readonly<Record<string, string>>> {
    const { env } = await this.accounts.startingAccount(
      { sessionId: id, taskId },
      (resolved) => this.pending.set(id, resolved),
    );
    return env;
  }

  public kept(sessionId: string): void {
    const started = this.pending.get(sessionId);
    this.pending.delete(sessionId);
    if (started !== undefined) {
      this.running.set(sessionId, started);
    }
  }

  public forgotten(sessionId: string): void {
    this.pending.delete(sessionId);
    this.running.delete(sessionId);
  }

  public accountOf(sessionId: string): ResolvedAccount | null {
    return this.running.get(sessionId) ?? null;
  }

  public sessionsOn(accountId: string): string[] {
    const on = [...this.pending, ...this.running]
      .filter(
        ([, { choice }]) =>
          choice.kind === "added" && choice.accountId === accountId,
      )
      .map(([sessionId]) => sessionId);
    return [...new Set(on)];
  }

  public turnOffWith(turnOff: (sessionId: string) => Promise<unknown>): void {
    this.accounts.turnOffWith({
      turnOffOn: async (accountId) => {
        await Promise.all(this.sessionsOn(accountId).map(turnOff));
      },
    });
  }
}
