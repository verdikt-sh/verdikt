import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetMemberTaskQuery } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query";
import type { GetMemberTaskResponseDto } from "@repo/core/modules/team/queries/get-member-task/get-member-task.response.dto";
import { MemberTaskService } from "@repo/core/modules/team/services/member-task/member-task.service";

@QueryHandler(GetMemberTaskQuery)
@Injectable()
export class GetMemberTaskQueryHandler implements IQueryHandler<GetMemberTaskQuery> {
  public constructor(private readonly memberTasks: MemberTaskService) {}

  public execute({
    props,
  }: GetMemberTaskQuery): Promise<GetMemberTaskResponseDto | null> {
    return this.memberTasks.read(props.taskId, props.space);
  }
}
