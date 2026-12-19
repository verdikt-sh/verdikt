import { Query } from "@nestjs/cqrs";
import type { ListAgentFilesResponseDto } from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.response.dto";

export interface ListAgentFilesProps {
  repoId: string;
}

export class ListAgentFilesQuery extends Query<ListAgentFilesResponseDto> {
  public constructor(public readonly props: ListAgentFilesProps) {
    super();
  }
}
