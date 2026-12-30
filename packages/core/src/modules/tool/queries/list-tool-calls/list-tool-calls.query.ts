import { Query } from "@nestjs/cqrs";
import type { SpaceRead } from "@repo/core/libs/space/space-read";
import type { ToolLevel } from "@repo/core/modules/tool/domain/tool/tool.types";
import type { ListToolCallsInSpacesResponseDto } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";

export interface ListToolCallsProps {
  repoId: string | null;
  name: string;
  level: ToolLevel;
  limit: number;
  space: SpaceRead;
}

export class ListToolCallsQuery extends Query<ListToolCallsInSpacesResponseDto> {
  public constructor(public readonly props: ListToolCallsProps) {
    super();
  }
}
