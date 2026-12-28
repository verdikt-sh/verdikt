import type { FlowDetail } from "@repo/sdk";
import { AGENT_OWN_MODEL } from "@repo/sdk/step-model";

import {
  useAgentList,
  useAgentModels,
  useAgentNames,
} from "~/api/agent.queries";
import { useDefaultChoice } from "~/hooks/use-default-choice";
import { modelOf } from "~/lib/choices";
import { cn } from "~/lib/cn";
import { messageOf } from "~/lib/messages";
import { modelsLeftOut } from "~/lib/step-settings";

type FlowModelNoteProps = {
  flow: Pick<FlowDetail, "steps" | "defaults">;
  played: { agent: string; model: string } | null;
  className?: string;
};

export function FlowModelNote({ flow, played, className }: FlowModelNoteProps) {
  const byDefault = useDefaultChoice();
  const agents = useAgentList();
  const nameOf = useAgentNames();
  const { agent, model } = played ?? {
    agent: byDefault.id,
    model: byDefault.kept?.model ?? AGENT_OWN_MODEL,
  };
  const models = useAgentModels(agent).data?.models;
  const leftOut = modelsLeftOut(flow, { played: { agent, model }, agents });
  if (leftOut.length === 0) {
    return null;
  }
  const { text } = messageOf("FLOWS.MODEL_OF_ANOTHER_AGENT", {
    models: new Intl.ListFormat("en-GB").format(leftOut),
    agent: nameOf(agent),
    used:
      model === AGENT_OWN_MODEL
        ? "its default model"
        : (modelOf(model, models)?.displayName ?? model),
  });
  return (
    <p role="status" className={cn("text-note-muted", className)}>
      {text}
    </p>
  );
}
