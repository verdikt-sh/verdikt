import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { CheckPathsQuery } from "@repo/core/modules/document/queries/check-paths/check-paths.query";
import type { CheckPathsResponseDto } from "@repo/core/modules/document/queries/check-paths/check-paths.response.dto";
import { FileContentService } from "@repo/core/modules/document/services/file-content/file-content.service";

@QueryHandler(CheckPathsQuery)
@Injectable()
export class CheckPathsQueryHandler implements IQueryHandler<CheckPathsQuery> {
  public constructor(private readonly contents: FileContentService) {}

  public async execute({
    props,
  }: CheckPathsQuery): Promise<CheckPathsResponseDto> {
    const kinds = await this.contents.kindsOf(props.taskId, props.paths);
    return {
      paths: props.paths.map((path, index) => ({
        path,
        kind: kinds[index] ?? null,
      })),
    };
  }
}
