import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import type { TriggerStop } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.types";

export const TRIGGER_READING_REPOSITORY = Symbol("TRIGGER_READING_REPOSITORY");

export interface SaveStopInput {
  stop: TriggerStop;
  at: Date;
}

export interface TriggerReadingRepositoryPort extends RepositoryPort<TriggerReadingAggregate> {
  findOf(automationIds: readonly string[]): Promise<TriggerReadingAggregate[]>;
  saveStop(
    automationId: string,
    input: SaveStopInput,
  ): Promise<TriggerReadingAggregate | null>;
}
