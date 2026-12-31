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

export interface QueuedOccurrencesInput {
  limit: number;
}

export interface ScheduledRangeInput {
  after: Date;
  until: Date;
}

export interface FinishedOccurrencesInput {
  automationIds: readonly string[];
  taskIds: readonly string[];
}

export interface OccurrenceRepositoryPort extends RepositoryPort<OccurrenceAggregate> {
  findStarting(): Promise<OccurrenceAggregate[]>;
  findUnsettled(): Promise<OccurrenceAggregate[]>;
  findOfTasks(taskIds: readonly string[]): Promise<OccurrenceAggregate[]>;
  findHeldOf(automationId: string): Promise<OccurrenceAggregate[]>;
  findUnsettledOf(automationId: string): Promise<OccurrenceAggregate[]>;
  findNotStarted(): Promise<OccurrenceAggregate[]>;
  findOpenOf(automationId: string): Promise<OccurrenceAggregate[]>;
  findNextQueued(automationId: string): Promise<OccurrenceAggregate | null>;
  findQueuedOf(
    automationId: string,
    input: QueuedOccurrencesInput,
  ): Promise<OccurrenceAggregate[]>;
  findQueued(): Promise<OccurrenceAggregate[]>;
  findLastScheduled(
    automationId: string,
    input: ScheduledRangeInput,
  ): Promise<OccurrenceAggregate | null>;
  findLastTried(
    before: OccurrenceAggregate,
  ): Promise<OccurrenceAggregate | null>;
  findLastOfEach(): Promise<OccurrenceAggregate[]>;
  findToArchive(
    input?: FinishedOccurrencesInput,
  ): Promise<OccurrenceAggregate[]>;
  findNeverArchived(): Promise<OccurrenceAggregate[]>;
  markArchived(taskIds: readonly string[], at: Date): Promise<void>;
  findPage(
    automationId: string,
    input: OccurrencePageInput,
  ): Promise<OccurrenceAggregate[]>;
}
