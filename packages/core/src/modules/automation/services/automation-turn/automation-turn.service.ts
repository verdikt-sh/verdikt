import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import { AutomationNotFoundException } from "@repo/core/modules/automation/domain/automation/automation.exceptions";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationProblemService } from "@repo/core/modules/automation/services/automation-problem/automation-problem.service";

type AutomationTurn = (
  automation: AutomationAggregate,
) => boolean | Promise<boolean>;

type OccurrenceChange = (
  occurrence: OccurrenceAggregate,
  otherHeld: readonly OccurrenceAggregate[],
) => boolean | Promise<boolean>;

@Injectable()
export class AutomationTurnService {
  readonly #turns = new KeyedQueue();

  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly notice: AutomationNoticeService,
    private readonly problems: AutomationProblemService,
  ) {}

  public async live(id: string): Promise<AutomationAggregate> {
    const automation = await this.automations.getById(id);
    if (automation === null || automation.isDeleted()) {
      throw new AutomationNotFoundException("no automation has this id", {
        metadata: { id },
      });
    }
    return automation;
  }

  public change(
    id: string,
    change: AutomationTurn,
  ): Promise<AutomationAggregate> {
    return this.#turns.run(id, async () => {
      const automation = await this.live(id);
      const before = automation.enabled ? automation.pause : null;
      if (await change(automation)) {
        await this.automations.save(automation);
        this.notice.changed(id);
        await this.problems.automationChanged(automation, before);
      }
      return automation;
    });
  }

  public changeOccurrence(
    { id, automationId }: Pick<OccurrenceAggregate, "id" | "automationId">,
    change: OccurrenceChange,
  ): Promise<OccurrenceAggregate | null> {
    return this.#turns.run(automationId, async () => {
      const [occurrence, held] = await Promise.all([
        this.occurrences.getById(id),
        this.occurrences.findHeldOf(automationId),
      ]);
      const others = held.filter((one) => one.id !== id);
      const heldBefore = new Map(held.map((one) => [one.id, one.hold]));
      if (occurrence !== null) {
        if (await change(occurrence, others)) {
          const occurrences = [occurrence, ...others];
          await this.occurrences.save(occurrences);
          this.notice.changed(automationId);
          await this.problems.occurrencesChanged({
            occurrences,
            heldBefore,
          });
        }
      }
      return occurrence;
    });
  }
}
