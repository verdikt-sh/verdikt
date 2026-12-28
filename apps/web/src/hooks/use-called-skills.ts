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

export function useCallingOf(): (agent: string) => SkillCalling {
  const agentOf = useAgentOf();
  return (id) => {
    const agent = agentOf(id);
    return {
      sign: agent?.skillSign ?? SKILL_PREFIX,
      folder: agent?.skillsFolder ?? null,
    };
  };
}

export function useCalledSkills(
  repoId: string | null,
  { start, agent }: { start: StartAsk; agent: string },
): CalledSkills {
  const agentCan = useAgentCan();
  const callingOf = useCallingOf();
  const { skills, reread } = useSkills(
    agentCan(agent, "skills") ? repoId : null,
    { ...start, agent },
  );
  return { skills, reread, calling: callingOf(agent) };
}
