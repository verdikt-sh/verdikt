import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";

export const OCCURRENCE_REPOSITORY = Symbol("OCCURRENCE_REPOSITORY");

export interface OccurrencePlace {
  namedAt: Date;
  id: string;
}

export interface OccurrencePageInput {
  after: OccurrencePlace | null;
  limit: number;
}

export interface OccurrenceRepositoryPort extends RepositoryPort<OccurrenceAggregate> {
  findStarting(): Promise<OccurrenceAggregate[]>;
  findUnsettled(): Promise<OccurrenceAggregate[]>;
  findOfTasks(taskIds: readonly string[]): Promise<OccurrenceAggregate[]>;
  findHeldOf(automationId: string): Promise<OccurrenceAggregate[]>;
  findUnsettledOf(automationId: string): Promise<OccurrenceAggregate[]>;
  findNotStarted(): Promise<OccurrenceAggregate[]>;
  findLastOfEach(): Promise<OccurrenceAggregate[]>;
  findPage(
    automationId: string,
    input: OccurrencePageInput,
  ): Promise<OccurrenceAggregate[]>;
}
