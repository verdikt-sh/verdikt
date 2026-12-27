import { Query } from "@nestjs/cqrs";
import type { ListToolFilesResponseDto } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.response.dto";

export interface ListToolFilesProps {
  repoId: string;
}

export class ListToolFilesQuery extends Query<ListToolFilesResponseDto> {
  public constructor(public readonly props: ListToolFilesProps) {
    super();
  }
}
