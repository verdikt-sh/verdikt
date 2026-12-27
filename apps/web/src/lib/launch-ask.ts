import type { FlowSummary } from "@repo/sdk";

import { messageOf } from "~/lib/messages";
import { isTooLong, PROMPT_LIMIT } from "~/lib/prompt-limit";

export const LAUNCH_TEXT_LABEL = "What should it work on?";

export function launchesFromList(
  flow: Pick<FlowSummary, "launchAsk" | "level">,
): boolean {
  return flow.level === "project" && flow.launchAsk === "nothing";
}

export function launchPromptOf(token: string, text: string | null): string {
  return text === null ? token : `${token} ${text}`;
}

export function launchTextErrorOf(token: string, text: string): string | null {
  if (text.trim() === "") {
    return messageOf("FLOW_FORM.TEXT_MISSING", { flow: token }).text;
  }
  return isTooLong(launchPromptOf(token, text))
    ? messageOf("FLOW_FORM.TOO_LONG", { limit: PROMPT_LIMIT }).text
    : null;
}
