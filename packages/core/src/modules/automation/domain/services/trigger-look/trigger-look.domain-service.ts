import { Injectable } from "@nestjs/common";
import type { WhoseChanges } from "@repo/core/modules/automation/domain/automation/automation.types";
import type { TriggerEventState } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.types";
import type { FoundEvent } from "@repo/core/modules/tool/domain/tool/trigger-tool.types";

const OLDEST_MS = 24 * 60 * 60_000;
const MOST_AT_ONCE = 20;

export interface JudgeInput {
  events: readonly FoundEvent[];
  whose: WhoseChanges;
  keyOwner: string | null;
  isFirst: boolean;
  hasGap: boolean;
  foundAt: Date;
}

interface DatedEvent {
  event: FoundEvent;
  at: Date;
}

export interface JudgedEvent extends DatedEvent {
  state: TriggerEventState;
}

export interface JudgedLook {
  found: JudgedEvent[];
  isBurst: boolean;
}

@Injectable()
export class TriggerLookDomainService {
  public tellsWhoCounts(whose: WhoseChanges, keyOwner: string | null): boolean {
    return whose.kind !== "mine" || keyOwner !== null;
  }

  public judge(input: JudgeInput): JudgedLook {
    const { events, foundAt, isFirst, hasGap } = input;
    const dated = events
      .map((event) => ({ event, at: this.dateOf(event, foundAt) }))
      .toReversed()
      .toSorted((one, other) => other.at.getTime() - one.at.getTime());
    if (isFirst) {
      return { found: this.as("known", dated), isBurst: false };
    }
    const found = dated.map((one) => ({
      ...one,
      state: this.stateOf(one, input),
    }));
    const left = found.filter(({ state }) => state === "counted");
    if (left.length <= MOST_AT_ONCE) {
      return { found, isBurst: false };
    }
    const rest = found.filter(({ state }) => state !== "counted");
    return hasGap
      ? {
          found: [
            ...left.slice(0, MOST_AT_ONCE),
            ...this.as("too-old", left.slice(MOST_AT_ONCE)),
            ...rest,
          ],
          isBurst: false,
        }
      : { found: [...this.as("asked", left), ...rest], isBurst: true };
  }

  private dateOf({ at }: FoundEvent, foundAt: Date): Date {
    return at === null || at > foundAt ? foundAt : at;
  }

  private stateOf(
    { event, at }: DatedEvent,
    { whose, keyOwner, foundAt }: JudgeInput,
  ): TriggerEventState {
    if (!this.counts(event, { whose, keyOwner })) {
      return "not-counted";
    }
    return foundAt.getTime() - at.getTime() > OLDEST_MS ? "too-old" : "counted";
  }

  private counts(
    { by }: FoundEvent,
    { whose, keyOwner }: Pick<JudgeInput, "whose" | "keyOwner">,
  ): boolean {
    switch (whose.kind) {
      case "everyone":
        return true;
      case "chosen":
        return by !== null && whose.people.includes(by.id);
      case "mine":
      default:
        return by?.id === keyOwner;
    }
  }

  private as(
    state: TriggerEventState,
    events: readonly DatedEvent[],
  ): JudgedEvent[] {
    return events.map(({ event, at }) => ({ event, at, state }));
  }
}
