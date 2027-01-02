import { Query } from "@nestjs/cqrs";

import type { ListOwnSideFilesResponseDto } from "~/conversations/queries/list-own-side-files/list-own-side-files.response.dto";

export interface ListOwnSideFilesProps {
  memberId: string;
  copyId: string;
  cursor: string | null;
  limit: number;
}

export class ListOwnSideFilesQuery extends Query<ListOwnSideFilesResponseDto> {
  public constructor(public readonly props: ListOwnSideFilesProps) {
    super();
  }
}
