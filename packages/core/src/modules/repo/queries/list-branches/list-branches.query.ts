import { Query } from "@nestjs/cqrs";
import type { ListBranchesResponseDto } from "@repo/core/modules/repo/queries/list-branches/list-branches.response.dto";

export interface ListBranchesProps {
  repoId: string;
}

export class ListBranchesQuery extends Query<ListBranchesResponseDto> {
  public constructor(public readonly props: ListBranchesProps) {
    super();
  }
}
