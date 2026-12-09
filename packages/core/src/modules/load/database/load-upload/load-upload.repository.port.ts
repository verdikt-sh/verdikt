import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { LoadUploadAggregate } from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";

export const LOAD_UPLOAD_REPOSITORY = Symbol("LOAD_UPLOAD_REPOSITORY");

export interface LoadUploadRepositoryPort extends RepositoryPort<LoadUploadAggregate> {}
