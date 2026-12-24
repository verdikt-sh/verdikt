import { PROMPT_MAX_LENGTH } from "@repo/sdk/task-title";

import { formatCount } from "~/lib/format";
import { messageOf, MESSAGES } from "~/lib/messages";

export type Loaded = {
  data: unknown;
  isError: boolean;
  refetch: () => unknown;
};

export type MenuExtra = { label: string; onSelect: () => void };

type FailedCode =
  | "REPOS.NOT_LOADED"
  | "PREFERENCES.NOT_LOADED"
  | "MODELS.NOT_LOADED";

type LoadCodes = {
  loading: "REPOS.LOADING" | "PREFERENCES.LOADING";
  failed: FailedCode;
};

export const REPOS_LOAD: LoadCodes = {
  loading: "REPOS.LOADING",
  failed: "REPOS.NOT_LOADED",
};

export const PREFERENCES_LOAD: LoadCodes = {
  loading: "PREFERENCES.LOADING",
  failed: "PREFERENCES.NOT_LOADED",
};

export const PROMPT_PLACEHOLDER =
  "Describe the task. Type / for skills, drop a file to insert its path.";

export const PROMPT_LIMIT = formatCount(PROMPT_MAX_LENGTH);

export const TOO_LONG = messageOf("PROMPT.TOO_LONG", { limit: PROMPT_LIMIT });

export function isTooLong(prompt: string): boolean {
  return prompt.trim().length > PROMPT_MAX_LENGTH;
}

export function typedIn(event: KeyboardEvent): boolean {
  return (
    (event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLInputElement) &&
    event.target.value !== ""
  );
}

export function placeholderOf(loaded: Loaded, codes: LoadCodes): string {
  return MESSAGES[loaded.isError ? codes.failed : codes.loading].text;
}

export function retryOf(loaded: Loaded, failed: FailedCode): MenuExtra[] {
  return loaded.isError && loaded.data === undefined
    ? [
        {
          label: MESSAGES[failed].action,
          onSelect: () => {
            void loaded.refetch();
          },
        },
      ]
    : [];
}
