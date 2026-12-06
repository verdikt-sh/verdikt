import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListMembersQuery } from "@repo/core/modules/server/queries/list-members/list-members.query";
import type { ListMembersResponseDto } from "@repo/core/modules/server/queries/list-members/list-members.response.dto";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";

@QueryHandler(ListMembersQuery)
@Injectable()
export class ListMembersQueryHandler implements IQueryHandler<ListMembersQuery> {
  public constructor(private readonly members: MemberService) {}

  public async execute({
    props,
  }: ListMembersQuery): Promise<ListMembersResponseDto> {
    return { members: await this.members.list(props.orgId) };
  }
}
