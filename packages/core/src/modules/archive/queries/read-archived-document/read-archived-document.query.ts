import { Query } from "@nestjs/cqrs";
import type { ReadArchivedDocumentResponseDto } from "@repo/core/modules/archive/queries/read-archived-document/read-archived-document.response.dto";

export interface ReadArchivedDocumentProps {
  taskId: string;
  path: string;
}

export class ReadArchivedDocumentQuery extends Query<ReadArchivedDocumentResponseDto> {
  public constructor(public readonly props: ReadArchivedDocumentProps) {
    super();
  }
}
