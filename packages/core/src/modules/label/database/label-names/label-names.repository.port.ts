import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";

export const LABEL_NAMES_REPOSITORY = Symbol("LABEL_NAMES_REPOSITORY");

export interface LabelNamesRepositoryPort extends RepositoryPort<LabelNamesAggregate> {
  findByIds(orgIds: Iterable<AggregateID>): Promise<LabelNamesAggregate[]>;
  saveReceived(names: LabelNamesAggregate): Promise<void>;
}
