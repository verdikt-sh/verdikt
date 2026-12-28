import { Query } from "@nestjs/cqrs";
import type { StartRefAsk } from "@repo/core/modules/repo/repo.service";
import type { ListSkillsResponseDto } from "@repo/core/modules/skill/queries/list-skills/list-skills.response.dto";

export interface ListSkillsProps extends StartRefAsk {
  repoId: string;
  agent: string | null;
}

export class ListSkillsQuery extends Query<ListSkillsResponseDto> {
  public constructor(public readonly props: ListSkillsProps) {
    super();
  }
}
