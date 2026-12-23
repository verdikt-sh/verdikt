import { useAddRepo } from "~/api/repo.mutations";
import { notifyFailure } from "~/lib/notify";

export function useAddRepository(
  onAdded: (repoId: string) => void,
): () => void {
  const addRepo = useAddRepo();
  return () => {
    addRepo.mutate(undefined, {
      onSuccess: (added) => {
        if (added !== null) {
          onAdded(added.id);
        }
      },
      onError: (error) => {
        notifyFailure(error, "REPO.NOT_ADDED");
      },
    });
  };
}
