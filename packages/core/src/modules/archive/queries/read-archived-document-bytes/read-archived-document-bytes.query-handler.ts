import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ReadArchivedDocumentBytesQuery } from "@repo/core/modules/archive/queries/read-archived-document-bytes/read-archived-document-bytes.query";
import { ArchivedDocumentService } from "@repo/core/modules/archive/services/archived-document/archived-document.service";
import type { DrawnFile } from "@repo/core/modules/document/document.service";

@QueryHandler(ReadArchivedDocumentBytesQuery)
@Injectable()
export class ReadArchivedDocumentBytesQueryHandler implements IQueryHandler<ReadArchivedDocumentBytesQuery> {
  public constructor(private readonly documents: ArchivedDocumentService) {}

  public execute({
    props,
  }: ReadArchivedDocumentBytesQuery): Promise<DrawnFile | null> {
    return this.documents.readDrawn(props);
  }
}
