import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { PendingRemovalAggregate } from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";

export const PENDING_REMOVAL_REPOSITORY = Symbol("PENDING_REMOVAL_REPOSITORY");

export interface PendingRemovalRepositoryPort extends RepositoryPort<PendingRemovalAggregate> {
  addWaited(ms: number): Promise<void>;
}
