import { Query } from "@nestjs/cqrs";
import type { ReadMemberDocumentBytesResponseDto } from "@repo/core/modules/team/queries/read-member-document-bytes/read-member-document-bytes.response.dto";

export interface ReadMemberDocumentBytesProps {
  taskId: string;
  path: string;
}

export class ReadMemberDocumentBytesQuery extends Query<ReadMemberDocumentBytesResponseDto | null> {
  public constructor(public readonly props: ReadMemberDocumentBytesProps) {
    super();
  }
}
