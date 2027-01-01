import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { SendRulesAggregate } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.aggregate";

export const SEND_RULES_REPOSITORY = Symbol("SEND_RULES_REPOSITORY");

export interface SendRulesRepositoryPort extends RepositoryPort<SendRulesAggregate> {
  forget(orgId: string): Promise<void>;
}
