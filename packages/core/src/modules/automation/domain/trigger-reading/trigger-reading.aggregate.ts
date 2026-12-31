import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  TriggerFailure,
  TriggerStop,
} from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.types";

const MINUTE_MS = 60_000;
const OVERLAP_MS = 10 * MINUTE_MS;
const FIRST_WINDOW_MS = 24 * 60 * MINUTE_MS;
const LONGEST_RETRY_MINUTES = 15;
const OFFLINE_RETRY_MINUTES = 1;
const WORTH_TELLING_MS = 60 * MINUTE_MS;
const RETRY_MINUTES = [1, 2, 4, 8, LONGEST_RETRY_MINUTES] as const;

interface TriggerReadingProps {
  firstReadAt: Date | null;
  since: Date | null;
  lookedAt: Date;
  nextLookAt: Date | null;
  failure: TriggerFailure | null;
  failingSince: Date | null;
  problem: string | null;
  toldAt: Date | null;
  tries: number;
  stop: TriggerStop | null;
  stoppedAt: Date | null;
  resumedAt: Date | null;
  keyOwner: string | null;
}

export interface GoodLook {
  at: Date;
  everyMinutes: number;
  keyOwner: string | null;
  isBurst: boolean;
}

export interface BadLook {
  at: Date;
  endedAt: Date;
  problem: string | null;
}

function plus(at: Date, ms: number): Date {
  return new Date(at.getTime() + ms);
}

export class TriggerReadingAggregate extends Entity<TriggerReadingProps> {
  public static begin(automationId: string, at: Date): TriggerReadingAggregate {
    return new TriggerReadingAggregate({
      id: automationId,
      props: {
        firstReadAt: null,
        since: null,
        lookedAt: at,
        nextLookAt: null,
        failure: null,
        failingSince: null,
        problem: null,
        toldAt: null,
        tries: 0,
        stop: null,
        stoppedAt: null,
        resumedAt: null,
        keyOwner: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get firstReadAt(): Date | null {
    return this.props.firstReadAt;
  }

  public get since(): Date | null {
    return this.props.since;
  }

  public get lookedAt(): Date {
    return this.props.lookedAt;
  }

  public get nextLookAt(): Date | null {
    return this.props.nextLookAt;
  }

  public get failure(): TriggerFailure | null {
    return this.props.failure;
  }

  public get failingSince(): Date | null {
    return this.props.failingSince;
  }

  public get problem(): string | null {
    return this.props.problem;
  }

  public get toldAt(): Date | null {
    return this.props.toldAt;
  }

  public get tries(): number {
    return this.props.tries;
  }

  public get stop(): TriggerStop | null {
    return this.props.stop;
  }

  public get stoppedAt(): Date | null {
    return this.props.stoppedAt;
  }

  public get resumedAt(): Date | null {
    return this.props.resumedAt;
  }

  public get keyOwner(): string | null {
    return this.props.keyOwner;
  }

  public get isFirst(): boolean {
    return this.props.firstReadAt === null;
  }

  public isDue(at: Date): boolean {
    const { stop, nextLookAt, lookedAt } = this.props;
    return (
      stop === null &&
      (nextLookAt === null || nextLookAt <= at || lookedAt > at)
    );
  }

  public sinceAt(at: Date): Date {
    const { since } = this.props;
    if (since === null) {
      return plus(at, -FIRST_WINDOW_MS);
    }
    const latest = plus(at, -OVERLAP_MS);
    return since > latest ? latest : since;
  }

  public hasGap(at: Date, everyMinutes: number): boolean {
    const { firstReadAt, lookedAt, resumedAt } = this.props;
    const followedUntil =
      resumedAt !== null && resumedAt > lookedAt ? resumedAt : lookedAt;
    return (
      firstReadAt !== null &&
      at.getTime() - followedUntil.getTime() >
        (everyMinutes + LONGEST_RETRY_MINUTES) * MINUTE_MS
    );
  }

  public triesAfresh(): void {
    this.props.tries = 0;
  }

  public read({ at, everyMinutes, keyOwner, isBurst }: GoodLook): void {
    this.props.firstReadAt ??= at;
    this.props.since = plus(at, -OVERLAP_MS);
    this.props.lookedAt = at;
    this.props.keyOwner = keyOwner;
    this.settles();
    this.props.nextLookAt = plus(at, everyMinutes * MINUTE_MS);
    if (isBurst) {
      this.stops("burst", at);
    }
    this.touch(at);
  }

  public failed(
    failure: TriggerFailure,
    { at, endedAt, problem }: BadLook,
  ): boolean {
    const before = this.props.failure;
    const { failingSince } = this.props;
    const goesOn =
      before !== null && (before === "offline") === (failure === "offline");
    const since = goesOn && failingSince !== null ? failingSince : at;
    this.props.failingSince = since;
    this.props.failure = failure;
    this.props.problem = problem;
    this.props.lookedAt = at;
    this.props.nextLookAt = plus(
      endedAt,
      this.minutesBeforeRetry(failure) * MINUTE_MS,
    );
    this.touch(endedAt);
    const isWorthTelling =
      failure === "broken" &&
      this.props.toldAt === null &&
      endedAt.getTime() - since.getTime() >= WORTH_TELLING_MS;
    if (isWorthTelling) {
      this.props.toldAt = endedAt;
    }
    return isWorthTelling;
  }

  public stopped(stop: TriggerStop, { at, endedAt, problem }: BadLook): void {
    this.props.lookedAt = at;
    this.settles();
    this.props.problem = problem;
    this.stops(stop, endedAt);
    this.touch(endedAt);
  }

  public resume(at: Date): boolean {
    if (this.props.stop === null) {
      return false;
    }
    this.props.stop = null;
    this.props.stoppedAt = null;
    this.props.problem = null;
    this.props.resumedAt = at;
    this.touch(at);
    return true;
  }

  private minutesBeforeRetry(failure: TriggerFailure): number {
    if (failure === "offline") {
      this.props.tries = 0;
      return OFFLINE_RETRY_MINUTES;
    }
    const minutes = RETRY_MINUTES[this.props.tries] ?? LONGEST_RETRY_MINUTES;
    this.props.tries += 1;
    return minutes;
  }

  private settles(): void {
    this.props.failure = null;
    this.props.failingSince = null;
    this.props.problem = null;
    this.props.toldAt = null;
    this.props.tries = 0;
  }

  private stops(stop: TriggerStop, at: Date): void {
    this.props.stop = stop;
    this.props.stoppedAt = at;
    this.props.nextLookAt = null;
  }
}
