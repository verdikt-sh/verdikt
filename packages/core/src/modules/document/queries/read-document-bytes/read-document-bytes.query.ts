import { Query } from "@nestjs/cqrs";
import type { DocumentBytesResponseDto } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.response.dto";

export interface ReadDocumentBytesProps {
  taskId: string;
  path: string;
}

export class ReadDocumentBytesQuery extends Query<DocumentBytesResponseDto | null> {
  public constructor(public readonly props: ReadDocumentBytesProps) {
    super();
  }
}
