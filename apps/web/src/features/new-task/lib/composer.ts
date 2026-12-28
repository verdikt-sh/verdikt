import type { Skill } from "@repo/sdk";

import { messageOf, MESSAGES } from "~/lib/messages";
import { PROMPT_LIMIT } from "~/lib/prompt-limit";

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
