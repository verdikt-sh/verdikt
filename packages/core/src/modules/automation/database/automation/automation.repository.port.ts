import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";

export const AUTOMATION_REPOSITORY = Symbol("AUTOMATION_REPOSITORY");

export interface InsertDueInput {
  occurrences: readonly OccurrenceAggregate[];
  checkedUntil: Date;
}

export interface AutomationRepositoryPort extends RepositoryPort<AutomationAggregate> {
  findOfRepo(repoId: string): Promise<AutomationAggregate[]>;
  findEnabled(): Promise<AutomationAggregate[]>;
  saveCheckedUntil(
    automations: readonly AutomationAggregate[],
    at: Date,
  ): Promise<void>;
  insertDue(
    automation: AutomationAggregate,
    input: InsertDueInput,
  ): Promise<boolean>;
}
