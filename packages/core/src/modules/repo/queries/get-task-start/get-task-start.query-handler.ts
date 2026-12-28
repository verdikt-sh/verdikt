import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetTaskStartQuery } from "@repo/core/modules/repo/queries/get-task-start/get-task-start.query";
import type { GetTaskStartResponseDto } from "@repo/core/modules/repo/queries/get-task-start/get-task-start.response.dto";
import { RepoService } from "@repo/core/modules/repo/repo.service";

@QueryHandler(GetTaskStartQuery)
@Injectable()
export class GetTaskStartQueryHandler implements IQueryHandler<GetTaskStartQuery> {
  public constructor(private readonly repos: RepoService) {}

  public async execute({
    props: { repoId, taskId },
  }: GetTaskStartQuery): Promise<GetTaskStartResponseDto> {
    const repo = await this.repos.get(repoId);
    return {
      startRef: await this.repos.startRefOf(repo, { startRef: null, taskId }),
    };
  }
}
