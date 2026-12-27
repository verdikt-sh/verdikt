import { Query } from "@nestjs/cqrs";
import type { ToolLevel } from "@repo/core/modules/tool/domain/tool/tool.types";
import type { ListToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";

export interface ListToolCallsProps {
  repoId: string | null;
  name: string;
  level: ToolLevel;
  limit: number;
}

export class ListToolCallsQuery extends Query<ListToolCallsResponseDto> {
  public constructor(public readonly props: ListToolCallsProps) {
    super();
  }
}
