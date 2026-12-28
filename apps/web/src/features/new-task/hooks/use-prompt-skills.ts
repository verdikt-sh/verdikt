import { type OfferedSkills, useSkills } from "~/api/skill.queries";
import type { ChosenAgent } from "~/features/new-task/hooks/use-agent-choice";
import { recalled, type SkillCalling } from "~/lib/skill-tokens";
import type { StartAsk } from "~/lib/start-ask";

type PromptPlace = {
  repoId: string | null;
  start: StartAsk;
  prompt: string;
  onPrompt: (prompt: string) => void;
};

export function usePromptSkills(
  chosen: ChosenAgent,
  { repoId, start, prompt, onPrompt }: PromptPlace,
): {
  skills: OfferedSkills;
  calling: SkillCalling;
  chosen: ChosenAgent;
} {
  const { id, listsSkills, sign, offered } = chosen;
  const skills = useSkills(listsSkills ? repoId : null, {
    ...start,
    agent: id,
  });
  return {
    skills,
    calling: { sign, folders: skills.folders },
    chosen: {
      ...chosen,
      pick: (picked) => {
        const to = offered.find((agent) => agent.id === picked)?.skillSign;
        const called =
          to === undefined || to === null
            ? prompt
            : recalled(prompt, {
                skills: skills.skills,
                from: sign,
                to,
              });
        if (called !== prompt) {
          onPrompt(called);
        }
        chosen.pick(picked);
      },
    },
  };
}
