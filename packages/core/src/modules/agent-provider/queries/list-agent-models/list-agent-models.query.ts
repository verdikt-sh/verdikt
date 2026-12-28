import { Query } from "@nestjs/cqrs";
import type { ListAgentModelsResponseDto } from "@repo/core/modules/agent-provider/queries/list-agent-models/list-agent-models.response.dto";

export interface ListAgentModelsProps {
  agent: string;
  fresh: boolean;
}

export class ListAgentModelsQuery extends Query<ListAgentModelsResponseDto> {
  public constructor(public readonly props: ListAgentModelsProps) {
    super();
  }
}
