import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";

export const TRIGGER_READING_REPOSITORY = Symbol("TRIGGER_READING_REPOSITORY");

export interface TriggerReadingRepositoryPort extends RepositoryPort<TriggerReadingAggregate> {
  findOf(automationIds: readonly string[]): Promise<TriggerReadingAggregate[]>;
}
