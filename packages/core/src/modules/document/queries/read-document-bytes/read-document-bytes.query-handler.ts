import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ReadDocumentBytesQuery } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.query";
import type { DocumentBytesResponseDto } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.response.dto";
import { FileContentService } from "@repo/core/modules/document/services/file-content/file-content.service";

@QueryHandler(ReadDocumentBytesQuery)
@Injectable()
export class ReadDocumentBytesQueryHandler implements IQueryHandler<ReadDocumentBytesQuery> {
  public constructor(private readonly files: FileContentService) {}

  public execute({
    props,
  }: ReadDocumentBytesQuery): Promise<DocumentBytesResponseDto | null> {
    return this.files.readDrawn(props.taskId, props.path);
  }
}
