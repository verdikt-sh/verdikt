import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListSkillsQuery } from "@repo/core/modules/skill/queries/list-skills/list-skills.query";
import type { ListSkillsResponseDto } from "@repo/core/modules/skill/queries/list-skills/list-skills.response.dto";
import { SkillService } from "@repo/core/modules/skill/skill.service";

@QueryHandler(ListSkillsQuery)
@Injectable()
export class ListSkillsQueryHandler implements IQueryHandler<ListSkillsQuery> {
  public constructor(private readonly skills: SkillService) {}

  public async execute({
    props: { repoId, ...start },
  }: ListSkillsQuery): Promise<ListSkillsResponseDto> {
    return { skills: await this.skills.list(repoId, start) };
  }
}
