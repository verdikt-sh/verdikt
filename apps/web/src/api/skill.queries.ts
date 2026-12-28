import type { Skill, SkillFolders } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { skillListQuery } from "~/lib/host-queries";
import { AT_DEFAULT, type SkillAsk } from "~/lib/start-ask";

export type OfferedSkills = {
  skills: readonly Skill[];
  outranked: readonly Skill[];
  folders: SkillFolders;
  loading: boolean;
  failed: boolean;
  reread: () => void;
};

const NO_FOLDERS: SkillFolders = { project: [], personal: [] };

export function useSkills(
  repoId: string | null,
  ask: SkillAsk = AT_DEFAULT,
): OfferedSkills {
  const query = useQuery({
    ...skillListQuery(repoId, ask),
    retryOnMount: false,
  });
  return {
    skills: query.data?.skills ?? [],
    outranked: query.data?.outranked ?? [],
    folders: query.data?.folders ?? NO_FOLDERS,
    loading: repoId !== null && query.isPending,
    failed: query.isError && query.data === undefined,
    reread: () => {
      if (repoId !== null) {
        void query.refetch({ cancelRefetch: false });
      }
    },
  };
}
