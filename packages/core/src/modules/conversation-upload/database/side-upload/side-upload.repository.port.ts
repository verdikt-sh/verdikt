import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { SideUploadAggregate } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.aggregate";

export const SIDE_UPLOAD_REPOSITORY = Symbol("SIDE_UPLOAD_REPOSITORY");

export interface SideUploadRepositoryPort extends RepositoryPort<SideUploadAggregate> {
  findOfUpload(uploadId: string): Promise<SideUploadAggregate[]>;
  findOfUploads(uploadIds: readonly string[]): Promise<SideUploadAggregate[]>;
}
