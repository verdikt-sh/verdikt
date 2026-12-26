import { ListSkillsQuery } from "@repo/core/modules/skill/queries/list-skills/list-skills.query";
import type { ListSkillsResponseDto } from "@repo/core/modules/skill/queries/list-skills/list-skills.response.dto";
import type { ListSkillsInput, SkillList } from "@repo/sdk";

export function toListSkillsQuery(input: ListSkillsInput): ListSkillsQuery {
  return new ListSkillsQuery({
    repoId: input.repoId,
    startRef: input.startRef,
    taskId: input.taskId,
  });
}

export function toSkillList(list: ListSkillsResponseDto): SkillList {
  return {
    skills: list.skills.map((skill) => ({
      name: skill.name,
      description: skill.description,
      level: skill.level,
    })),
  };
}
