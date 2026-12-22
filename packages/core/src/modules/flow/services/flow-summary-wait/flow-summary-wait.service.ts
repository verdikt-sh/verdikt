import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";

const SUMMARY_WAIT_MS = 10_000;

const SUMMARY_CHECK_MS = 1000;

export interface SummaryCheckTurn {
  token: symbol;
  waited: boolean;
}

type CheckSummary = (turn: SummaryCheckTurn) => Promise<void>;

interface SummaryWait {
  token: symbol;
  until: number;
  check: CheckSummary;
  timer: ClockTimer;
}

@Injectable()
export class FlowSummaryWaitService implements OnModuleDestroy {
  private readonly waits = new Map<string, SummaryWait>();
  private stopped = false;

  public constructor(private readonly clock: ClockService) {}

  public onModuleDestroy(): void {
    this.stopped = true;
    for (const { timer } of this.waits.values()) {
      timer.cancel();
    }
    this.waits.clear();
  }

  public checksLater(sessionId: string, check: CheckSummary): void {
    if (this.stopped) {
      return;
    }
    const earlier = this.waits.get(sessionId) ?? null;
    earlier?.timer.cancel();
    const now = this.clock.now().getTime();
    const until = earlier?.until ?? now + SUMMARY_WAIT_MS;
    const token = Symbol(sessionId);
    this.waits.set(sessionId, {
      token,
      until,
      check,
      timer: this.clock.timer(new Date(now + SUMMARY_CHECK_MS), () => {
        void check({ token, waited: this.clock.now().getTime() >= until });
      }),
    });
  }

  public isCurrent(sessionId: string, token: symbol): boolean {
    return this.waits.get(sessionId)?.token === token;
  }

  public async checksLast(sessionId: string): Promise<void> {
    const wait = this.waits.get(sessionId) ?? null;
    if (wait === null) {
      return;
    }
    wait.timer.cancel();
    await wait.check({ token: wait.token, waited: true });
    if (!this.isCurrent(sessionId, wait.token)) {
      await this.checksLast(sessionId);
    }
  }

  public over(sessionId: string): void {
    this.waits.get(sessionId)?.timer.cancel();
    this.waits.delete(sessionId);
  }
}
