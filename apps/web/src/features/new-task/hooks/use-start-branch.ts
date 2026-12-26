import type { Repo, RepoBranch, StartBranch } from "@repo/sdk";

import { useChooseStartBranch } from "~/api/repo.mutations";
import { useBranches, useLoadedBranches } from "~/api/repo.queries";
import { notifyFailure } from "~/lib/notify";
import { defaultOf } from "~/lib/start-branches";

export type StartFrom = {
  repoId: string;
  chosen: StartBranch | null;
  choose: (branch: RepoBranch) => void;
};

export function useStartBranch(repo: Repo | null): StartFrom | null {
  const { mutate } = useChooseStartBranch();
  if (repo === null) {
    return null;
  }
  return {
    repoId: repo.id,
    chosen: repo.startBranch,
    choose: (branch) => {
      mutate(
        { repoId: repo.id, branch },
        {
          onError: (error) => {
            notifyFailure(error, "REPO.BRANCH_NOT_CHOSEN");
          },
        },
      );
    },
  };
}

export function useStartName({ repoId, chosen }: StartFrom): string | null {
  const { data } = useBranches(chosen === null ? repoId : null);
  return chosen?.name ?? defaultOf(data?.branches ?? [])?.name ?? null;
}

export function useLoadedStartName(start: StartFrom | null): string | null {
  const { data } = useLoadedBranches(start?.repoId ?? null);
  if (start === null) return null;
  return start.chosen?.name ?? defaultOf(data?.branches ?? [])?.name ?? null;
}
