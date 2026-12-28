import type { RunnersOf } from "@repo/host/command/command-plan";
import { SkillListRunner } from "@repo/host/command/runners/skill/skill-list.runner";

export const skillRunners: RunnersOf<"skill"> = {
  "skill list": new SkillListRunner(),
};
