import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { FlowChangeAggregate } from "@repo/core/modules/flow/domain/flow-change/flow-change.aggregate";

export const FLOW_CHANGE_REPOSITORY = Symbol("FLOW_CHANGE_REPOSITORY");

export interface FlowChangeRepositoryPort extends RepositoryPort<FlowChangeAggregate> {}
