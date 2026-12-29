import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { SyncRow } from "@repo/core/libs/sync/sync-outbox";
import {
  backoffMs,
  LONGEST_WAIT_MS,
  SHOWN_AFTER,
  SLOWLY,
  SOON,
} from "@repo/core/modules/sync/domain/sync-pace/sync-pace.catalog";
import { UNSENT_RULES } from "@repo/core/modules/sync/domain/unsent-write/unsent-rules.catalog";
import type {
  SyncedName,
  UnsentKey,
  UnsentReason,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";

export interface TriedWrite extends UnsentKey {
  owner: string;
  revision: number;
  rowUpdatedAt: Date;
}

export interface UnsentWriteProps extends TriedWrite {
  reason: UnsentReason;
  attempts: number;
  firstFailedAt: Date;
  nextAttemptAt: Date | null;
  shown: boolean;
  overtaken: SyncRow | null;
}

export interface UnsentFailure {
  reason: UnsentReason;
  at: Date;
  random: number;
  shownBefore: boolean;
}

const OVERTAKEN_ID = "overtaken";

export function unsentIdOf({ orgId, name, rowId }: UnsentKey): string {
  return `${orgId}:${name}:${rowId}`;
}

export function overtakenIdOf(key: UnsentKey): string {
  return `${unsentIdOf(key)}:${OVERTAKEN_ID}`;
}

export function isOvertakenId(id: string): boolean {
  return id.endsWith(`:${OVERTAKEN_ID}`);
}

export class UnsentWriteAggregate extends Entity<UnsentWriteProps> {
  public static fail(
    write: TriedWrite,
    failure: UnsentFailure,
  ): UnsentWriteAggregate {
    const { at, reason } = failure;
    const unsent = new UnsentWriteAggregate({
      id: unsentIdOf(write),
      props: {
        ...write,
        reason,
        attempts: 0,
        firstFailedAt: at,
        nextAttemptAt: null,
        shown: failure.shownBefore,
        overtaken: null,
      },
      createdAt: at,
      updatedAt: at,
    });
    unsent.failedAgain(failure);
    return unsent;
  }

  public static isTriedAgain(reason: UnsentReason): boolean {
    const { retry } = UNSENT_RULES[reason];
    return retry === "soon" || retry === "slowly";
  }

  public overtakenBy(at: Date, refused: SyncRow): UnsentWriteAggregate {
    const { orgId, name, rowId } = this.props;
    return new UnsentWriteAggregate({
      id: overtakenIdOf({ orgId, name, rowId }),
      props: {
        ...this.props,
        reason: "overtaken",
        nextAttemptAt: null,
        shown: true,
        overtaken: refused,
      },
      createdAt: this.props.firstFailedAt,
      updatedAt: at,
    });
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get name(): SyncedName {
    return this.props.name;
  }

  public get rowId(): string {
    return this.props.rowId;
  }

  public get owner(): string {
    return this.props.owner;
  }

  public get revision(): number {
    return this.props.revision;
  }

  public get rowUpdatedAt(): Date {
    return this.props.rowUpdatedAt;
  }

  public get reason(): UnsentReason {
    return this.props.reason;
  }

  public get attempts(): number {
    return this.props.attempts;
  }

  public get firstFailedAt(): Date {
    return this.props.firstFailedAt;
  }

  public get nextAttemptAt(): Date | null {
    return this.props.nextAttemptAt;
  }

  public get shown(): boolean {
    return this.props.shown;
  }

  public get overtaken(): SyncRow | null {
    return this.props.overtaken;
  }

  public get retriesAlone(): boolean {
    return UnsentWriteAggregate.isTriedAgain(this.props.reason);
  }

  public get retryable(): boolean {
    return UNSENT_RULES[this.props.reason].retry !== "never";
  }

  public restedSince(at: Date, ms: number): boolean {
    return Math.abs(at.getTime() - this.updatedAt.getTime()) >= ms;
  }

  public isDue(at: Date): boolean {
    if (this.props.nextAttemptAt === null) {
      return false;
    }
    const wait = this.props.nextAttemptAt.getTime() - at.getTime();
    return wait <= 0 || wait > LONGEST_WAIT_MS;
  }

  public failedAgain({
    reason,
    at,
    random,
  }: Omit<UnsentFailure, "shownBefore">): void {
    const rule = UNSENT_RULES[reason];
    const attempts = this.props.attempts + 1;
    const pace = rule.retry === "soon" ? SOON : SLOWLY;
    this.props.reason = reason;
    this.props.attempts = attempts;
    this.props.nextAttemptAt = this.retriesAlone
      ? new Date(at.getTime() + backoffMs(pace, { attempts, random }))
      : null;
    this.props.shown ||=
      rule.shown === "at-once" ||
      (attempts >= SHOWN_AFTER.attempts &&
        at.getTime() - this.props.firstFailedAt.getTime() >= SHOWN_AFTER.ms);
    this.touch(at);
  }

  public retryNow(at: Date): void {
    if (!this.retryable) {
      return;
    }
    this.props.nextAttemptAt = at;
    this.touch(at);
  }

  public startOver(at: Date): void {
    if (!this.retriesAlone) {
      return;
    }
    this.props.attempts = 0;
    this.props.firstFailedAt = at;
    this.retryNow(at);
  }
}
