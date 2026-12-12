import { Query } from "@nestjs/cqrs";
import type { DocumentKind } from "@repo/server-contract/document-path";

import type { ReadDocumentResponseDto } from "~/documents/queries/read-document/read-document.response.dto";

export interface ReadDocumentProps {
  memberId: string;
  id: string;
  kinds: readonly DocumentKind[];
}

export class ReadDocumentQuery extends Query<ReadDocumentResponseDto> {
  public constructor(public readonly props: ReadDocumentProps) {
    super();
  }
}
