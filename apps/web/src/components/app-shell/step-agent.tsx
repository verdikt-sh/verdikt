import type { FlowStep } from "@repo/sdk";

import { useOtherAgent } from "~/api/agent.queries";
import { AgentMark } from "~/components/agent-mark";

type StepAgentProps = {
  step: Pick<FlowStep, "agent">;
  className: string;
};

export function StepAgent({ step, className }: StepAgentProps) {
  return (
    <AgentMark
      mark={useOtherAgent(step.agent)}
      name="hidden"
      className={className}
    />
  );
}
