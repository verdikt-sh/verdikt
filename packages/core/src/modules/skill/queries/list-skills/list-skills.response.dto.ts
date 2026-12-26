import type { ListedSkill } from "@repo/core/modules/skill/domain/skill/skill.types";

export interface ListSkillsResponseDto {
  skills: ListedSkill[];
}
