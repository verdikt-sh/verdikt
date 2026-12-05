import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { FrictionUploadAggregate } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.aggregate";
import type { FrictionMember } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";

export const FRICTION_UPLOAD_REPOSITORY = Symbol("FRICTION_UPLOAD_REPOSITORY");

export interface FrictionUploadRepositoryPort extends RepositoryPort<FrictionUploadAggregate> {
  findOfMember(member: FrictionMember): Promise<FrictionUploadAggregate | null>;
}
