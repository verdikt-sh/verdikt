import { Query } from "@nestjs/cqrs";
import type { ListToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";

export class ListTaskToolCallsQuery extends Query<ListToolCallsResponseDto> {
  public constructor(public readonly props: { taskId: string }) {
    super();
  }
}
