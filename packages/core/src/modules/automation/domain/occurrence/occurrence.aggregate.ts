import { Entity } from "@repo/core/libs/ddd/entity.base";
import { uuidsV7InOrder, uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  type FailedStep,
  type LateReason,
  type OccurrenceHold,
  type OccurrenceMissed,
  type OccurrenceReason,
  type OccurrenceResult,
  type OccurrenceSettlement,
  type OccurrenceState,
  type OccurrenceTrigger,
  type SkipReason,
  SKIP_REASONS,
} from "@repo/core/modules/automation/domain/occurrence/occurrence.types";

interface OccurrenceProps {
  automationId: string;
  automationName: string;
  trigger: OccurrenceTrigger;
  eventId: string | null;
  scheduledFor: Date | null;
  namedAt: Date;
  state: OccurrenceState;
  reason: OccurrenceReason | null;
  lateReason: LateReason | null;
  missed: OccurrenceMissed | null;
  taskId: string;
  approved: boolean;
  hold: OccurrenceHold | null;
  startedAt: Date | null;
  result: OccurrenceResult | null;
  endedAt: Date | null;
  failedStep: FailedStep | null;
  archivedAt: Date | null;
}

export interface ReserveOccurrenceInput {
  id: string;
  taskId: string;
  automation: { id: string; name: string };
  trigger: OccurrenceTrigger;
  scheduledFor: Date | null;
  lateReason: LateReason | null;
  namedAt: Date;
  at: Date;
}

export interface MissedOccurrenceInput {
  id: string;
  taskId: string;
  automation: { id: string; name: string };
  from: Date;
  missed: OccurrenceMissed;
  lateReason: LateReason | null;
  at: Date;
}

export interface QueueOccurrenceInput {
  id: string;
  taskId: string;
  automation: { id: string; name: string };
  eventId: string;
  at: Date;
}

export class OccurrenceAggregate extends Entity<OccurrenceProps> {
  public static reserve({
    id,
    taskId,
    automation,
    trigger,
    scheduledFor,
    lateReason,
    namedAt,
    at,
  }: ReserveOccurrenceInput): OccurrenceAggregate {
    return new OccurrenceAggregate({
      id,
      props: {
        automationId: automation.id,
        automationName: automation.name,
        trigger,
        eventId: null,
        scheduledFor,
        namedAt,
        state: "starting",
        reason: null,
        lateReason,
        missed: null,
        taskId,
        approved: false,
        hold: null,
        startedAt: null,
        result: null,
        endedAt: null,
        failedStep: null,
        archivedAt: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public static missed({
    from,
    missed,
    ...input
  }: MissedOccurrenceInput): OccurrenceAggregate {
    const occurrence = OccurrenceAggregate.reserve({
      ...input,
      trigger: "schedule",
      scheduledFor: from,
      namedAt: missed.to,
    });
    occurrence.props.state = "missed";
    occurrence.props.missed = missed;
    return occurrence;
  }

  public static queue({
    eventId,
    at,
    ...input
  }: QueueOccurrenceInput): OccurrenceAggregate {
    const occurrence = OccurrenceAggregate.reserve({
      ...input,
      trigger: "event",
      scheduledFor: null,
      lateReason: null,
      namedAt: at,
      at,
    });
    occurrence.props.state = "queued";
    occurrence.props.eventId = eventId;
    return occurrence;
  }

  public static queueAll(
    events: readonly { id: string }[],
    { automation, at }: Pick<QueueOccurrenceInput, "automation" | "at">,
  ): OccurrenceAggregate[] {
    const ids = uuidsV7InOrder(events.length, at);
    return events.map(({ id: eventId }, index) =>
      OccurrenceAggregate.queue({
        id: ids[index] ?? uuidV7(at),
        taskId: uuidV7(at),
        automation,
        eventId,
        at,
      }),
    );
  }

  public get automationId(): string {
    return this.props.automationId;
  }

  public get automationName(): string {
    return this.props.automationName;
  }

  public get trigger(): OccurrenceTrigger {
    return this.props.trigger;
  }

  public get eventId(): string | null {
    return this.props.eventId;
  }

  public get scheduledFor(): Date | null {
    return this.props.scheduledFor;
  }

  public get namedAt(): Date {
    return this.props.namedAt;
  }

  public get state(): OccurrenceState {
    return this.props.state;
  }

  public get skipReason(): SkipReason | null {
    return SKIP_REASONS.find((reason) => reason === this.props.reason) ?? null;
  }

  public get reason(): OccurrenceReason | null {
    return this.props.reason;
  }

  public get lateReason(): LateReason | null {
    return this.props.lateReason;
  }

  public get missed(): OccurrenceMissed | null {
    return this.props.missed;
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get isApproved(): boolean {
    return this.props.approved;
  }

  public get hold(): OccurrenceHold | null {
    return this.props.hold;
  }

  public get startedAt(): Date | null {
    return this.props.startedAt;
  }

  public get result(): OccurrenceResult | null {
    return this.props.result;
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
  }

  public get failedStep(): FailedStep | null {
    return this.props.failedStep;
  }

  public get archivedAt(): Date | null {
    return this.props.archivedAt;
  }

  public takesTurn(at: Date): boolean {
    if (this.props.state !== "queued") {
      return false;
    }
    this.props.state = "starting";
    this.touch(at);
    return true;
  }

  public waitsAgain(at: Date): boolean {
    if (this.props.state !== "starting" || this.props.eventId === null) {
      return false;
    }
    this.props.state = "queued";
    this.props.approved = false;
    this.touch(at);
    return true;
  }

  public started(at: Date): void {
    this.props.state = "started";
    this.props.reason = null;
    this.props.hold = null;
    this.props.startedAt = at;
    this.touch(at);
  }

  public held(hold: OccurrenceHold, at: Date): void {
    this.props.state = "held";
    this.props.reason = hold.reason;
    this.props.hold = hold;
    this.touch(at);
  }

  public skipped(reason: SkipReason, at: Date): void {
    this.props.state = "skipped";
    this.props.reason = reason;
    this.touch(at);
  }

  public approve(at: Date): boolean {
    if (this.props.state !== "held") {
      return false;
    }
    this.props.approved = true;
    this.props.state = "starting";
    this.props.reason = null;
    this.props.hold = null;
    this.touch(at);
    return true;
  }

  public setAside(at: Date): boolean {
    if (this.props.state !== "held" && this.props.state !== "queued") {
      return false;
    }
    this.skipped("by-you", at);
    return true;
  }

  public isNewerThan(other: OccurrenceAggregate): boolean {
    return this.namedAt.getTime() > other.namedAt.getTime();
  }

  public reservedAgain(taskId: string): void {
    this.props.taskId = taskId;
  }

  public settled(settlement: OccurrenceSettlement | null, at: Date): boolean {
    const result = settlement?.result ?? null;
    const failedStep = settlement?.failedStep ?? null;
    if (
      this.props.state !== "started" ||
      (result === this.props.result &&
        failedStep?.number === this.props.failedStep?.number &&
        failedStep?.name === this.props.failedStep?.name)
    ) {
      return false;
    }
    this.props.result = result;
    this.props.endedAt = settlement?.endedAt ?? null;
    this.props.failedStep = failedStep;
    this.touch(at);
    return true;
  }
}
