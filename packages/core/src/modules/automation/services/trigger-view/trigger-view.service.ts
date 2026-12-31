import { Inject, Injectable } from "@nestjs/common";
import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import {
  TRIGGER_READING_REPOSITORY,
  type TriggerReadingRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import { toTriggerEventResponse } from "@repo/core/modules/automation/mappers/trigger-event.mapper";
import type {
  TriggerReadingResponseDto,
  TriggerTroubleResponseDto,
} from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";
import type { TriggerEventResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import {
  OccurrenceCountService,
  type WaitingCounts,
} from "@repo/core/modules/automation/services/occurrence-count/occurrence-count.service";

const ASKED_EVENTS_SHOWN = 100;
const NONE_WAIT: WaitingCounts = { queued: 0, asked: 0 };

@Injectable()
export class TriggerViewService {
  public constructor(
    @Inject(TRIGGER_READING_REPOSITORY)
    private readonly readings: TriggerReadingRepositoryPort,
    @Inject(TRIGGER_EVENT_REPOSITORY)
    private readonly events: TriggerEventRepositoryPort,
    private readonly counts: OccurrenceCountService,
  ) {}

  public async readingsOf(
    automations: readonly AutomationAggregate[],
  ): Promise<Map<string, TriggerReadingResponseDto>> {
    const ids = automations
      .filter(({ starts }) => starts.kind === "tool")
      .map(({ id }) => id);
    const [readings, waiting] = await Promise.all([
      this.readings.findOf(ids),
      this.counts.waitingOf(ids),
    ]);
    const byId = new Map(readings.map((reading) => [reading.id, reading]));
    return new Map(
      ids.map((id) => [
        id,
        this.viewOf(byId.get(id) ?? null, waiting.get(id) ?? NONE_WAIT),
      ]),
    );
  }

  public async askedEvents(
    automationId: string,
  ): Promise<TriggerEventResponseDto[]> {
    const asked = await this.events.findAsked(automationId, {
      limit: ASKED_EVENTS_SHOWN,
    });
    return asked.map(toTriggerEventResponse);
  }

  public async titlesOf(
    occurrences: readonly OccurrenceAggregate[],
  ): Promise<Map<string, string>> {
    const found = await this.events.findOf(
      occurrences.flatMap(({ eventId }) => eventId ?? []),
    );
    return new Map(found.map(({ id, title }) => [id, title]));
  }

  private viewOf(
    reading: TriggerReadingAggregate | null,
    waiting: WaitingCounts,
  ): TriggerReadingResponseDto {
    return {
      lookedAt: reading?.lookedAt ?? null,
      nextLookAt: reading?.nextLookAt ?? null,
      failure: this.troubleOf(reading, {
        reason: reading?.failure ?? null,
        since: reading?.failingSince ?? null,
      }),
      stop: this.troubleOf(reading, {
        reason: reading?.stop ?? null,
        since: reading?.stoppedAt ?? null,
      }),
      ...waiting,
    };
  }

  private troubleOf<Reason>(
    reading: TriggerReadingAggregate | null,
    { reason, since }: { reason: Reason | null; since: Date | null },
  ): TriggerTroubleResponseDto<Reason> | null {
    return reading === null || reason === null
      ? null
      : {
          reason,
          since: since ?? reading.lookedAt,
          problem: reading.problem,
        };
  }
}
