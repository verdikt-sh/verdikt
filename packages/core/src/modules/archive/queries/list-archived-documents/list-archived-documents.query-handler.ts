import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListArchivedDocumentsQuery } from "@repo/core/modules/archive/queries/list-archived-documents/list-archived-documents.query";
import type { ListArchivedDocumentsResponseDto } from "@repo/core/modules/archive/queries/list-archived-documents/list-archived-documents.response.dto";
import { ArchivedDocumentService } from "@repo/core/modules/archive/services/archived-document/archived-document.service";

@QueryHandler(ListArchivedDocumentsQuery)
@Injectable()
export class ListArchivedDocumentsQueryHandler implements IQueryHandler<ListArchivedDocumentsQuery> {
  public constructor(private readonly documents: ArchivedDocumentService) {}

  public execute({
    props,
  }: ListArchivedDocumentsQuery): Promise<ListArchivedDocumentsResponseDto> {
    return this.documents.list(props.taskId);
  }
}
