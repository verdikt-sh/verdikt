import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { StorageMoveAggregate } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type { MovedKind } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";

export const STORAGE_MOVE_REPOSITORY = Symbol("STORAGE_MOVE_REPOSITORY");

export interface StorageMoveRepositoryPort extends RepositoryPort<StorageMoveAggregate> {
  getByItem(item: {
    kind: MovedKind;
    itemId: string;
  }): Promise<StorageMoveAggregate | null>;
  deleteOfOrganisation(orgId: string): Promise<void>;
  saveDurably(move: StorageMoveAggregate): Promise<void>;
}
