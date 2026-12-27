import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";

export const AUTOMATION_REPOSITORY = Symbol("AUTOMATION_REPOSITORY");

export interface AutomationRepositoryPort extends RepositoryPort<AutomationAggregate> {
  findOfRepo(repoId: string): Promise<AutomationAggregate[]>;
}
