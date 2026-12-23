import type { Repo } from "@repo/sdk";

import { useFlows } from "~/api/flow.queries";
import { usePreferences } from "~/api/preference.queries";
import { useRepos } from "~/api/repo.queries";
import { chosenRepoOf, repoOfFlow } from "~/lib/chosen-repo";

type ChosenRepo = {
  repos: ReturnType<typeof useRepos>;
  preferences: ReturnType<typeof usePreferences>;
  lastRepo: string | null;
  repo: Repo | null;
  home: Repo | null;
  flows: ReturnType<typeof useFlows>;
};

export function useChosenRepo(flowId = "", repoId = ""): ChosenRepo {
  const repos = useRepos();
  const preferences = usePreferences();
  const lastRepo = preferences.data?.lastRepo ?? null;
  const known = repos.data?.repos ?? [];
  const home = repoOfFlow(known, flowId);
  const repo =
    home ??
    known.find((one) => one.id === repoId) ??
    chosenRepoOf(known, lastRepo);
  const flows = useFlows(repo?.id ?? null);
  return {
    repos,
    preferences,
    lastRepo,
    repo,
    home,
    flows,
  };
}
