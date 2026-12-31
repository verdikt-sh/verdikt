import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";

export const TRIGGER_EVENT_REPOSITORY = Symbol("TRIGGER_EVENT_REPOSITORY");

export interface TriggerEventRepositoryPort extends RepositoryPort<TriggerEventAggregate> {
  findKnown(
    automationId: string,
    keys: readonly string[],
  ): Promise<TriggerEventAggregate[]>;
}
