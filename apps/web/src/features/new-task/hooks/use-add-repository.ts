import { useSavePreference } from "~/api/preference.mutations";
import { useAddRepo } from "~/api/repo.mutations";
import { notifySaveRefused, notifyFailure } from "~/lib/notify";

export function useAddRepository(): () => void {
  const addRepo = useAddRepo();
  const choose = useSavePreference(notifySaveRefused);
  return () => {
    addRepo.mutate(undefined, {
      onSuccess: (added) => {
        if (added !== null) {
          choose({ name: "lastRepo", value: added.id });
        }
      },
      onError: (error) => {
        notifyFailure(error, "REPO.NOT_ADDED");
      },
    });
  };
}
