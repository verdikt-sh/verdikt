import type { Repo } from "@repo/sdk";

import { useFlows } from "~/api/flow.queries";
import { usePreferences } from "~/api/preference.queries";
import { useRepos } from "~/api/repo.queries";
import { chosenRepoOf } from "~/lib/chosen-repo";

type ChosenRepo = {
  repos: ReturnType<typeof useRepos>;
  preferences: ReturnType<typeof usePreferences>;
  lastRepo: string | null;
  repo: Repo | null;
  flows: ReturnType<typeof useFlows>;
};

export function useChosenRepo(): ChosenRepo {
  const repos = useRepos();
  const preferences = usePreferences();
  const lastRepo = preferences.data?.lastRepo ?? null;
  const repo = chosenRepoOf(repos.data?.repos ?? [], lastRepo);
  const flows = useFlows(repo?.id ?? null);
  return {
    repos,
    preferences,
    lastRepo,
    repo,
    flows,
  };
}
