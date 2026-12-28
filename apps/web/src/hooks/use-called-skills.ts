import type { Skill } from "@repo/sdk";

import { useAgentCan, useAgentOf } from "~/api/agent.queries";
import { useSkills } from "~/api/skill.queries";
import { SKILL_PREFIX, type SkillCalling } from "~/lib/skill-tokens";
import type { StartAsk } from "~/lib/start-ask";

export type CalledSkills = {
  skills: readonly Skill[];
  calling: SkillCalling;
  reread: () => void;
};

export function useSkillSignOf(): (agent: string) => string {
  const agentOf = useAgentOf();
  return (id) => agentOf(id)?.skillSign ?? SKILL_PREFIX;
}

export function useCalledSkills(
  repoId: string | null,
  { start, agent }: { start: StartAsk; agent: string },
): CalledSkills {
  const agentCan = useAgentCan();
  const signOf = useSkillSignOf();
  const { skills, folders, reread } = useSkills(
    agentCan(agent, "skills") ? repoId : null,
    { ...start, agent },
  );
  return { skills, reread, calling: { sign: signOf(agent), folders } };
}
