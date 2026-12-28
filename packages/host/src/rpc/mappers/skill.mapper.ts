import { ListSkillsQuery } from "@repo/core/modules/skill/queries/list-skills/list-skills.query";
import type { ListSkillsResponseDto } from "@repo/core/modules/skill/queries/list-skills/list-skills.response.dto";
import type { ListSkillsInput, Skill, SkillList } from "@repo/sdk";

export function toListSkillsQuery(input: ListSkillsInput): ListSkillsQuery {
  return new ListSkillsQuery({
    repoId: input.repoId,
    agent: input.agent,
    startRef: input.startRef,
    taskId: input.taskId,
  });
}

function toSkill(skill: ListSkillsResponseDto["skills"][number]): Skill {
  return {
    name: skill.name,
    description: skill.description,
    level: skill.level,
  };
}

export function toSkillList(list: ListSkillsResponseDto): SkillList {
  return {
    skills: list.skills.map(toSkill),
    outranked: list.outranked.map(toSkill),
    folders: {
      project: list.folders.project,
      personal: list.folders.personal,
    },
  };
}
