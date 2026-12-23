import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { LoadUploadPosition } from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";
import type { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";

export interface RollUpsAfter {
  after: LoadUploadPosition;
  before: Date;
  limit: number | null;
}

export const ROLL_UP_REPOSITORY = Symbol("ROLL_UP_REPOSITORY");

export interface RollUpRepositoryPort extends RepositoryPort<RollUpAggregate> {
  findLatestBefore(before: Date): Promise<RollUpAggregate | null>;
  findAfter(query: RollUpsAfter): Promise<RollUpAggregate[]>;
  deleteBefore(before: Date): Promise<void>;
}
