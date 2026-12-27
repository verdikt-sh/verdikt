import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetArchivedTaskQuery } from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.query";
import type { GetArchivedTaskResponseDto } from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.response.dto";
import { ArchivedTaskService } from "@repo/core/modules/archive/services/archived-task/archived-task.service";

@QueryHandler(GetArchivedTaskQuery)
@Injectable()
export class GetArchivedTaskQueryHandler implements IQueryHandler<GetArchivedTaskQuery> {
  public constructor(private readonly tasks: ArchivedTaskService) {}

  public execute({
    props,
  }: GetArchivedTaskQuery): Promise<GetArchivedTaskResponseDto | null> {
    return this.tasks.read(props.taskId);
  }
}
