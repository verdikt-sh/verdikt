import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import type { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";

export const AUTOMATION_REPOSITORY = Symbol("AUTOMATION_REPOSITORY");

export interface InsertDueInput {
  occurrences: readonly OccurrenceAggregate[];
  checkedUntil: Date;
}

export interface InsertFoundInput {
  reading: TriggerReadingAggregate;
  events: readonly TriggerEventAggregate[];
  occurrences: readonly OccurrenceAggregate[];
  forgetsSeenBefore: Date | null;
}

export interface InsertAnsweredInput {
  reading: TriggerReadingAggregate;
  burstAt: Date;
  occurrences: readonly OccurrenceAggregate[];
}

export interface AutomationRepositoryPort extends RepositoryPort<AutomationAggregate> {
  findOfRepo(repoId: string): Promise<AutomationAggregate[]>;
  findFollowed(): Promise<AutomationAggregate[]>;
  findTriggered(): Promise<AutomationAggregate[]>;
  findOfOrganisation(orgId: string): Promise<AutomationAggregate[]>;
  isWaiting(id: string): Promise<boolean>;
  saveReceived(automation: AutomationAggregate): Promise<void>;
  startWaiting(orgId: string): Promise<void>;
  forgetWaiting(orgId: string): Promise<void>;
  saveCheckedUntil(
    automations: readonly AutomationAggregate[],
    at: Date,
  ): Promise<void>;
  insertDue(
    automation: AutomationAggregate,
    input: InsertDueInput,
  ): Promise<boolean>;
  insertFound(
    automation: AutomationAggregate,
    input: InsertFoundInput,
  ): Promise<boolean>;
  insertAnswered(
    automation: AutomationAggregate,
    input: InsertAnsweredInput,
  ): Promise<boolean>;
}
