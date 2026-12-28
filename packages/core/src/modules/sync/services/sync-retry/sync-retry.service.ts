import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  atLeast,
  backoffMs,
  LONGEST_WAIT_MS,
  SOON,
} from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";

class Hold {
  private attempts = 0;
  private until = 0;
  private failedAt = 0;

  public get endsAt(): number {
    return this.until;
  }

  public get isOwed(): boolean {
    return this.until > 0;
  }

  public holds(now: number): boolean {
    return now < this.until && this.until - now <= LONGEST_WAIT_MS;
  }

  public failed(now: number, retryAfterMs: number | null): void {
    this.attempts += 1;
    const wait = backoffMs(SOON, {
      attempts: this.attempts,
      random: Math.random(),
    });
    this.until = now + atLeast(wait, retryAfterMs);
    this.failedAt = now;
  }

  public restedSince(now: number, ms: number): boolean {
    return Math.abs(now - this.failedAt) >= ms;
  }

  public rest(now: number, ms: number): void {
    this.until = now + ms;
  }

  public release(): void {
    this.until = 0;
  }

  public passed(): void {
    this.attempts = 0;
    this.until = 0;
  }
}

export interface Trouble {
  readonly since: number;
  readonly tried: Set<string>;
}

export interface TriedWrite {
  row: string;
  key: string;
}

interface Pace {
  readonly sends: Hold;
  readonly pulls: Hold;
  readonly probes: Hold;
  readonly passes: Hold;
  readonly failedInARow: Map<string, string>;
  readonly failedSinceStart: Set<string>;
  trouble: Trouble | null;
  timer: NodeJS.Timeout | null;
}

export interface NextAttemptInput {
  unsentAt: Date | null;
  resendAt?: Date | null;
  wake: () => void;
}

@Injectable()
export class SyncRetryService {
  private readonly paces = new Map<string, Pace>();

  public constructor(private readonly clock: ClockService) {}

  public sendsHeld(orgId: string): boolean {
    return this.of(orgId).sends.holds(this.now());
  }

  public pullsHeld(orgId: string): boolean {
    return this.of(orgId).pulls.holds(this.now());
  }

  public probesHeld(orgId: string): boolean {
    return this.of(orgId).probes.holds(this.now());
  }

  public probed(orgId: string): void {
    this.of(orgId).probes.rest(this.now(), SOON.firstMs);
  }

  public holdSends(orgId: string, retryAfterMs: number | null): void {
    this.of(orgId).sends.failed(this.now(), retryAfterMs);
  }

  public holdPulls(orgId: string, retryAfterMs: number | null): void {
    this.of(orgId).pulls.failed(this.now(), retryAfterMs);
  }

  public passBroke(orgId: string): void {
    this.of(orgId).passes.failed(this.now(), null);
  }

  public passEnded(orgId: string): void {
    const pace = this.paces.get(orgId);
    pace?.passes.passed();
    if (pace?.probes.holds(this.now()) === false) {
      pace.probes.release();
    }
  }

  public sendsPassed(orgId: string): void {
    this.of(orgId).sends.passed();
  }

  public pullsPassed(orgId: string): void {
    this.of(orgId).pulls.passed();
  }

  public release(orgId: string): void {
    const { sends, pulls, probes } = this.of(orgId);
    sends.release();
    pulls.release();
    probes.release();
  }

  public releasePulls(orgId: string): void {
    this.of(orgId).pulls.release();
  }

  public releaseRested(orgId: string, ms: number): void {
    const { sends } = this.of(orgId);
    if (sends.restedSince(this.now(), ms)) {
      sends.release();
    }
  }

  public reset(orgId: string): void {
    const { sends, pulls, probes } = this.of(orgId);
    sends.passed();
    pulls.passed();
    probes.release();
  }

  public writeFailed(orgId: string, { row, key }: TriedWrite): string[] {
    const { failedInARow, failedSinceStart } = this.of(orgId);
    failedSinceStart.add(key);
    failedInARow.set(row, key);
    return [...failedInARow.values()];
  }

  public hasFailed(orgId: string, key: string): boolean {
    return this.paces.get(orgId)?.failedSinceStart.has(key) ?? false;
  }

  public writesAnswered(orgId: string): void {
    this.paces.get(orgId)?.failedInARow.clear();
  }

  public inTrouble(orgId: string): boolean {
    return this.troubleOf(orgId) !== null;
  }

  public enterTrouble(orgId: string, tried: readonly string[]): void {
    const pace = this.of(orgId);
    pace.trouble ??= { since: this.now(), tried: new Set() };
    for (const key of tried) pace.trouble.tried.add(key);
  }

  public troubleOf(orgId: string): Trouble | null {
    return this.paces.get(orgId)?.trouble ?? null;
  }

  public leaveTrouble(orgId: string): void {
    const pace = this.of(orgId);
    pace.trouble = null;
    pace.failedInARow.clear();
    pace.sends.passed();
  }

  public arm(
    orgId: string,
    { unsentAt, resendAt = null, wake }: NextAttemptInput,
  ): void {
    this.disarm(orgId);
    const pace = this.of(orgId);
    const now = this.now();
    const all = [pace.sends, pace.pulls, pace.probes, pace.passes];
    const owed = all
      .filter(({ isOwed }) => isOwed)
      .map((hold) => (hold.holds(now) ? hold.endsAt : now));
    const sendsAt = pace.sends.holds(now) ? pace.sends.endsAt : 0;
    const unsent =
      unsentAt === null ? [] : [Math.max(unsentAt.getTime(), sendsAt)];
    const resend = resendAt === null ? [] : [resendAt.getTime()];
    const dues = [...owed, ...unsent, ...resend];
    if (dues.length === 0) {
      return;
    }
    const due = Math.min(...dues);
    const wait = due > now ? due - now : SOON.firstMs;
    pace.timer = setTimeout(
      () => {
        pace.timer = null;
        for (const hold of all) {
          if (!hold.holds(due)) hold.release();
        }
        wake();
      },
      Math.min(wait, LONGEST_WAIT_MS),
    );
    pace.timer.unref();
  }

  public disarm(orgId: string): void {
    const pace = this.paces.get(orgId);
    if (pace !== undefined && pace.timer !== null) {
      clearTimeout(pace.timer);
      pace.timer = null;
    }
  }

  public stop(orgId: string): void {
    this.disarm(orgId);
    this.paces.delete(orgId);
  }

  public stopAll(): void {
    for (const orgId of Array.from(this.paces.keys())) {
      this.stop(orgId);
    }
  }

  private now(): number {
    return this.clock.now().getTime();
  }

  private of(orgId: string): Pace {
    const known = this.paces.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const pace: Pace = {
      sends: new Hold(),
      pulls: new Hold(),
      probes: new Hold(),
      passes: new Hold(),
      failedInARow: new Map(),
      failedSinceStart: new Set(),
      trouble: null,
      timer: null,
    };
    this.paces.set(orgId, pace);
    return pace;
  }
}
