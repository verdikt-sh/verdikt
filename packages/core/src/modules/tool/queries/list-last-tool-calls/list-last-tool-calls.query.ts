import { Query } from "@nestjs/cqrs";
import type { SpaceRead } from "@repo/core/libs/space/space-read";
import type { ListLastToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.response.dto";

export interface ListLastToolCallsProps {
  space: SpaceRead;
}

export class ListLastToolCallsQuery extends Query<ListLastToolCallsResponseDto> {
  public constructor(public readonly props: ListLastToolCallsProps) {
    super();
  }
}
