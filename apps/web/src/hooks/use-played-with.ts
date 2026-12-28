import { AGENT_OWN_MODEL } from "@repo/sdk/step-model";

import { useDefaultChoice } from "~/hooks/use-default-choice";
import type { PlayedChoice } from "~/lib/step-settings";

export function usePlayedWith(played: PlayedChoice | null): PlayedChoice {
  const { id, kept } = useDefaultChoice();
  return played ?? { agent: id, model: kept?.model ?? AGENT_OWN_MODEL };
}
