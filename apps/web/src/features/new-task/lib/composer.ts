import type { Skill } from "@repo/sdk";

import { messageOf } from "~/lib/messages";
import { PROMPT_LIMIT } from "~/lib/prompt-limit";

export const NO_SKILLS: readonly Skill[] = [];

export const PROMPT_PLACEHOLDER =
  "Describe the task. Type / for skills, drop a file to insert its path.";

export const TOO_LONG = messageOf("PROMPT.TOO_LONG", { limit: PROMPT_LIMIT });

export function typedIn(event: KeyboardEvent): boolean {
  return (
    (event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLInputElement) &&
    event.target.value !== ""
  );
}
