import { Query } from "@nestjs/cqrs";
import type { SpaceRead } from "@repo/core/libs/space/space-read";
import type { ListArchivedResponseDto } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";

export class ListArchivedQuery extends Query<ListArchivedResponseDto> {
  public constructor(public readonly props: { space: SpaceRead }) {
    super();
  }
}
