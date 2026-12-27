import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ReadArchivedDocumentQuery } from "@repo/core/modules/archive/queries/read-archived-document/read-archived-document.query";
import type { ReadArchivedDocumentResponseDto } from "@repo/core/modules/archive/queries/read-archived-document/read-archived-document.response.dto";
import { ArchivedDocumentService } from "@repo/core/modules/archive/services/archived-document/archived-document.service";

@QueryHandler(ReadArchivedDocumentQuery)
@Injectable()
export class ReadArchivedDocumentQueryHandler implements IQueryHandler<ReadArchivedDocumentQuery> {
  public constructor(private readonly documents: ArchivedDocumentService) {}

  public execute({
    props,
  }: ReadArchivedDocumentQuery): Promise<ReadArchivedDocumentResponseDto> {
    return this.documents.read(props);
  }
}
