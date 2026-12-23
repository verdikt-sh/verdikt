import { useAddRepo } from "~/api/repo.mutations";
import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { notifyFailure } from "~/lib/notify";

export function useAddRepository(): () => void {
  const addRepo = useAddRepo();
  const choose = useChooseRepo();
  return () => {
    addRepo.mutate(undefined, {
      onSuccess: (added) => {
        if (added !== null) {
          choose(added.id);
        }
      },
      onError: (error) => {
        notifyFailure(error, "REPO.NOT_ADDED");
      },
    });
  };
}
