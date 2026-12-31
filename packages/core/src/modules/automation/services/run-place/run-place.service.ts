import { Inject, Injectable } from "@nestjs/common";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { EventQueueDomainService } from "@repo/core/modules/automation/domain/services/event-queue/event-queue.domain-service";
import { OccurrenceViewService } from "@repo/core/modules/automation/services/occurrence-view/occurrence-view.service";

@Injectable()
export class RunPlaceService {
  public constructor(
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly views: OccurrenceViewService,
    private readonly rules: EventQueueDomainService,
  ) {}

  public async isTaken(
    automationId: string,
    { except }: { except: string | null } = { except: null },
  ): Promise<boolean> {
    const open = (await this.occurrences.findOpenOf(automationId)).filter(
      ({ id }) => id !== except,
    );
    return (
      open.some(({ state }) => state !== "started") ||
      (await this.someWorks(open))
    );
  }

  public async stillWorks(automationId: string): Promise<boolean> {
    return this.someWorks(await this.occurrences.findUnsettledOf(automationId));
  }

  private async someWorks(
    started: readonly OccurrenceAggregate[],
  ): Promise<boolean> {
    const states = await this.views.statesOf(started);
    return [...states.values()].some(({ status }) =>
      this.rules.keepsItsPlace(status),
    );
  }
}
