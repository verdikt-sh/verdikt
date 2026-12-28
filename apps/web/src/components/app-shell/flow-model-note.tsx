import type { FlowDetail } from "@repo/sdk";
import { AGENT_OWN_MODEL, isModelOfAnother } from "@repo/sdk/step-model";

import {
  useAgentList,
  useAgentModels,
  useAgentNames,
} from "~/api/agent.queries";
import { usePlayedWith } from "~/hooks/use-played-with";
import { modelOf } from "~/lib/choices";
import { cn } from "~/lib/cn";
import { messageOf } from "~/lib/messages";
import type { PlayedChoice } from "~/lib/step-settings";

type FlowModelNoteProps = {
  flow: Pick<FlowDetail, "modelsAsked">;
  played: PlayedChoice | null;
  className?: string;
};

export function FlowModelNote({ flow, played, className }: FlowModelNoteProps) {
  const agents = useAgentList();
  const nameOf = useAgentNames();
  const { agent, model } = usePlayedWith(played);
  const models = useAgentModels(agent).data?.models;
  const leftOut = flow.modelsAsked.filter((asked) =>
    isModelOfAnother(asked, { agent, agents }),
  );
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
