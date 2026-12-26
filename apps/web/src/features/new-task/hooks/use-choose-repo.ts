import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { useSavePreference } from "~/api/preference.mutations";
import { branchListQuery } from "~/lib/host-queries";
import { notifySaveRefused } from "~/lib/notify";

export function useChooseRepo(): (repoId: string) => void {
  const navigate = useNavigate({ from: "/new-task" });
  const queryClient = useQueryClient();
  const save = useSavePreference(notifySaveRefused);
  return (repoId) => {
    save({ name: "lastRepo", value: repoId });
    void queryClient.query(branchListQuery(repoId)).catch(() => null);
    void navigate({
      search: (search) => ({ ...search, pick: "", repo: repoId }),
      replace: true,
    });
  };
}
