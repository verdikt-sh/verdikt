import type { Skill } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { skillListQuery } from "~/lib/host-queries";
import { AT_DEFAULT, type StartAsk } from "~/lib/start-ask";

export function useSkills(
  repoId: string | null,
  start: StartAsk = AT_DEFAULT,
): {
  skills: Skill[];
  reread: () => void;
} {
  const query = useQuery({
    ...skillListQuery(repoId, start),
    retryOnMount: false,
  });
  return {
    skills: query.data?.skills ?? [],
    reread: () => {
      if (repoId !== null) {
        void query.refetch();
      }
    },
  };
}
