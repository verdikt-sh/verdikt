import type { Repo, RepoBranch } from "@repo/sdk";

import { useChooseStartBranch } from "~/api/repo.mutations";
import { useBranches } from "~/api/repo.queries";
import { notifyFailure } from "~/lib/notify";

export type StartFrom = {
  repoId: string;
  name: string | null;
  other: string | null;
  ref: string | null;
  choose: (branch: RepoBranch) => void;
};

export function useStartBranch(repo: Repo | null): StartFrom | null {
  const { data } = useBranches(repo?.id ?? null);
  const { mutate } = useChooseStartBranch();
  if (repo === null) {
    return null;
  }
  const chosen = repo.startBranch;
  const standard = data?.branches.find(({ isDefault }) => isDefault) ?? null;
  return {
    repoId: repo.id,
    name: chosen?.name ?? standard?.name ?? null,
    other: chosen?.name ?? null,
    ref: chosen?.ref ?? standard?.ref ?? null,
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
