import { Query } from "@nestjs/cqrs";
import type { ListArchivedDocumentsResponseDto } from "@repo/core/modules/archive/queries/list-archived-documents/list-archived-documents.response.dto";

export interface ListArchivedDocumentsProps {
  taskId: string;
}

export class ListArchivedDocumentsQuery extends Query<ListArchivedDocumentsResponseDto> {
  public constructor(public readonly props: ListArchivedDocumentsProps) {
    super();
  }
}
