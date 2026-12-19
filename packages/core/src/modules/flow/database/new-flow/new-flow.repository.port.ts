import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { NewFlowAggregate } from "@repo/core/modules/flow/domain/new-flow/new-flow.aggregate";

export const NEW_FLOW_REPOSITORY = Symbol("NEW_FLOW_REPOSITORY");

export interface NewFlowRepositoryPort extends RepositoryPort<NewFlowAggregate> {}
