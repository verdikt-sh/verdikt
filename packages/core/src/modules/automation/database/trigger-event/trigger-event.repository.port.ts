import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";

export const TRIGGER_EVENT_REPOSITORY = Symbol("TRIGGER_EVENT_REPOSITORY");

export interface FindAskedInput {
  limit: number | null;
}

export interface TriggerEventRepositoryPort extends RepositoryPort<TriggerEventAggregate> {
  findKnown(
    automationId: string,
    keys: readonly string[],
  ): Promise<TriggerEventAggregate[]>;
  findOf(ids: readonly string[]): Promise<TriggerEventAggregate[]>;
  findNextQueuedOf(
    automationIds: readonly string[],
  ): Promise<TriggerEventAggregate[]>;
  findAsked(
    automationId: string,
    input: FindAskedInput,
  ): Promise<TriggerEventAggregate[]>;
}
