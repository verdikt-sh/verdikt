import type { FlowDefaults, FlowStep } from "@repo/sdk";

import {
  useAgentList,
  useAgentModels,
  useAgentNames,
} from "~/api/agent.queries";
import { usePlayedWith } from "~/hooks/use-played-with";
import { type PlayedChoice, stepSettingsOf } from "~/lib/step-settings";

export function useStepSettings(
  step: Pick<FlowStep, "agent" | "model" | "effort">,
  { defaults, played }: { defaults: FlowDefaults; played: PlayedChoice | null },
): string {
  const playedWith = usePlayedWith(played);
  const agents = useAgentList();
  const agentNameOf = useAgentNames();
  const models = useAgentModels(step.agent ?? playedWith.agent).data?.models;
  return stepSettingsOf({
    step,
    defaults,
    played: playedWith,
    agents,
    models,
    agentNameOf,
  });
}
