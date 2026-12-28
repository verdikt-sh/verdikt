import type { Repo } from "@repo/sdk";

import { useFlows } from "~/api/flow.queries";
import { usePreferences } from "~/api/preference.queries";
import { useRepos } from "~/api/repo.queries";
import { chosenRepoOf, keptRepoOf, repoOfFlow } from "~/lib/chosen-repo";
import type { StartLike } from "~/lib/flow-form";
import { startAskOf } from "~/lib/start-ask";

type ChosenRepo = {
  repos: ReturnType<typeof useRepos>;
  preferences: ReturnType<typeof usePreferences>;
  lastRepo: string | null;
  repo: Repo | null;
  home: Repo | null;
  flows: ReturnType<typeof useFlows>;
};

type Asked = { named?: string | null; like?: StartLike | null };

export function useChosenRepo(
  flowId = "",
  { named = null, like = null }: Asked = {},
): ChosenRepo {
  const repos = useRepos();
  const preferences = usePreferences();
  const lastRepo = preferences.data?.lastRepo ?? null;
  const known = (repos.data?.repos ?? []).map((one) =>
    like?.repoId === one.id ? { ...one, startBranch: like.branch } : one,
  );
  const home = repoOfFlow(known, flowId);
  const repo =
    home ??
    (named === null
      ? chosenRepoOf(known, lastRepo)
      : keptRepoOf(known, { named, lastRepo }));
  const flows = useFlows(repo?.id ?? null, startAskOf(repo));
  return {
    repos,
    preferences,
    lastRepo,
    repo,
    home,
    flows,
  };
}
