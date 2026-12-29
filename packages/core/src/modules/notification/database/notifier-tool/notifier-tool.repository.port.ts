import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { NotifierToolAggregate } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";

export const NOTIFIER_TOOL_REPOSITORY = Symbol("NOTIFIER_TOOL_REPOSITORY");

export interface NotifierToolRepositoryPort extends RepositoryPort<NotifierToolAggregate> {}
