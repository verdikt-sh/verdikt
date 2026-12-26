import type { Repo, SuggestAnswer, SuggestInput } from "@repo/sdk";
import { SUGGEST_QUERY_MAX_LENGTH } from "@repo/sdk/task-title";
import { useEffect, useRef, useState } from "react";

import { useKeptSuggestions, useSuggestions } from "~/api/flow.queries";
import { startRefOf } from "~/lib/start-ask";

const QUIET_MS = 250;

export type InputSuggestions = {
  suggestions: readonly { value: string; label: string }[];
  loading: boolean;
  search: (query: string) => void;
};

function isSuperseded(answer: SuggestAnswer): boolean {
  return answer.kind === "failed" && answer.reason === "superseded";
}

export function useInputSuggestions({
  repo,
  flow,
  input,
}: {
  repo: Repo | null;
  flow: string;
  input: string;
}): { answer: SuggestAnswer | null; suggested: InputSuggestions } {
  const [query, setQuery] = useState<string | null>(null);
  const [answered, setAnswered] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );
  const askOf = (typed: string | null): SuggestInput | null =>
    typed === null || repo === null
      ? null
      : {
          repoId: repo.id,
          startRef: startRefOf(repo),
          flow,
          input,
          query: typed.slice(0, SUGGEST_QUERY_MAX_LENGTH),
        };
  const { answer, loading } = useSuggestions(askOf(query));
  const kept = useKeptSuggestions(askOf(answered));
  const fresh = answer === null || isSuperseded(answer) ? null : answer;
  if (fresh !== null && answered !== query) {
    setAnswered(query);
  }
  const shown = fresh ?? kept;
  return {
    answer: shown,
    suggested: {
      suggestions: shown?.kind === "suggestions" ? shown.suggestions : [],
      loading: loading && shown === null,
      search: (next) => {
        clearTimeout(timer.current);
        if (query === null || next === "") {
          setQuery(next);
          return;
        }
        timer.current = setTimeout(() => {
          setQuery(next);
        }, QUIET_MS);
      },
    },
  };
}
