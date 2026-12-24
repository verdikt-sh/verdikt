import type { Repo } from "@repo/sdk";

import { useAddRepo } from "~/api/repo.mutations";
import { notifyFailure } from "~/lib/notify";

export function useConnectRepo(onConnected?: (repo: Repo) => void): () => void {
  const addRepo = useAddRepo();
  return () => {
    addRepo.mutate(undefined, {
      onSuccess: (added) => {
        if (added !== null) {
          onConnected?.(added);
        }
      },
      onError: (error) => {
        notifyFailure(error, "REPO.NOT_ADDED");
      },
    });
  };
}
