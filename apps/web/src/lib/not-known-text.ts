import type { NotKnown } from "@repo/sdk";

import { messageOf } from "~/lib/messages";

const NAMELESS_MODEL = "this model";

function notKnownText({ reason, agent, model }: NotKnown): string {
  return messageOf(`COST.${reason}`, {
    agent,
    model: model ?? NAMELESS_MODEL,
  }).text;
}

export function notKnownTexts(notKnown: readonly NotKnown[]): string[] {
  return [...new Set(notKnown.map(notKnownText))];
}
