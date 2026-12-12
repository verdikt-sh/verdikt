import { Query } from "@nestjs/cqrs";
import type { DocumentSharingResponseDto } from "@repo/core/modules/shareable-document/queries/document-sharing/document-sharing.response.dto";

export interface DocumentSharingProps {
  taskId: string;
}

export class DocumentSharingQuery extends Query<DocumentSharingResponseDto> {
  public constructor(public readonly props: DocumentSharingProps) {
    super();
  }
}
