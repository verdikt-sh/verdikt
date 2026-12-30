import { Query } from "@nestjs/cqrs";
import type { ListArchivedResponseDto } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";

export class ListArchivedQuery extends Query<ListArchivedResponseDto> {
  public constructor(public readonly props: { orgId: string | null }) {
    super();
  }
}
