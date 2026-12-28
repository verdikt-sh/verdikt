import type { FlowDefaults, FlowStep } from "@repo/sdk";

import {
  useAgentList,
  useAgentModels,
  useAgentNames,
  useDefaultAgent,
} from "~/api/agent.queries";
import { stepSettingsOf } from "~/lib/step-settings";

export function useStepSettings(
  step: Pick<FlowStep, "agent" | "model" | "effort">,
  defaults: FlowDefaults,
): string {
  const byDefault = useDefaultAgent();
  const agents = useAgentList();
  const agentNameOf = useAgentNames();
  const models = useAgentModels(step.agent ?? byDefault).data?.models;
  return stepSettingsOf({
    step,
    defaults,
    byDefault,
    agents,
    models,
    agentNameOf,
  });
}
