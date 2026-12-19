import type { SuggestAnswer } from "@repo/sdk";
import { SUGGEST_QUERY_MAX_LENGTH } from "@repo/sdk/task-title";
import { useEffect, useState } from "react";

import { useSuggestions } from "~/api/flow.queries";

const QUIET_MS = 250;

type InputSuggestions = {
  answer: SuggestAnswer | null;
  ask: () => void;
};

export function useInputSuggestions({
  repoId,
  flow,
  input,
  query,
  suggests,
}: {
  repoId: string | null;
  flow: string;
  input: string;
  query: string;
  suggests: boolean;
}): InputSuggestions {
  const [asked, setAsked] = useState(false);
  const [resting, setResting] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => {
      setResting(query);
    }, QUIET_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [query]);
  const answer = useSuggestions(
    suggests && asked && repoId !== null
      ? {
          repoId,
          flow,
          input,
          query: resting.slice(0, SUGGEST_QUERY_MAX_LENGTH),
        }
      : null,
  );
  return {
    answer,
    ask: () => {
      setAsked(true);
    },
  };
}
