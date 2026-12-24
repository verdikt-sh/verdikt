import { useNavigate } from "@tanstack/react-router";

import { useSavePreference } from "~/api/preference.mutations";
import { notifySaveRefused } from "~/lib/notify";

export function useChooseRepo(): (repoId: string) => void {
  const navigate = useNavigate({ from: "/new-task" });
  const save = useSavePreference(notifySaveRefused);
  return (repoId) => {
    save({ name: "lastRepo", value: repoId });
    void navigate({
      search: (search) => ({ ...search, pick: "", repo: repoId }),
      replace: true,
    });
  };
}
