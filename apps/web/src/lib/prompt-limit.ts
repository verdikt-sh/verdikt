import { PROMPT_MAX_LENGTH } from "@repo/sdk/task-title";

import { formatCount } from "~/lib/format";

export const PROMPT_LIMIT = formatCount(PROMPT_MAX_LENGTH);

export function isTooLong(prompt: string): boolean {
  return prompt.trim().length > PROMPT_MAX_LENGTH;
}
