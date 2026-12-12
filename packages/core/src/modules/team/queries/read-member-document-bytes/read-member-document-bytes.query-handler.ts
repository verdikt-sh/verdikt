import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ReadMemberDocumentBytesQuery } from "@repo/core/modules/team/queries/read-member-document-bytes/read-member-document-bytes.query";
import type { ReadMemberDocumentBytesResponseDto } from "@repo/core/modules/team/queries/read-member-document-bytes/read-member-document-bytes.response.dto";
import { MemberDocumentReaderService } from "@repo/core/modules/team/services/member-document-reader/member-document-reader.service";

@QueryHandler(ReadMemberDocumentBytesQuery)
@Injectable()
export class ReadMemberDocumentBytesQueryHandler implements IQueryHandler<ReadMemberDocumentBytesQuery> {
  public constructor(
    private readonly memberDocuments: MemberDocumentReaderService,
  ) {}

  public execute({
    props,
  }: ReadMemberDocumentBytesQuery): Promise<ReadMemberDocumentBytesResponseDto | null> {
    return this.memberDocuments.readDrawn(props);
  }
}
