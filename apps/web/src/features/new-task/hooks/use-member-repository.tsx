import type { Repo } from "@repo/sdk";
import { useState } from "react";

import { useAddRepo } from "~/api/repo.mutations";
import { useRepos } from "~/api/repo.queries";
import { usePickUpRepo } from "~/api/team.queries";
import { RepositoryMenu } from "~/features/new-task/components/repository-menu";
import { notifyFailure } from "~/lib/notify";

type MemberRepository = {
  repo: Pick<Repo, "id" | "name"> | null;
  unknown: boolean;
  ask: () => void;
  menu: React.ReactNode;
};

const CHOOSE = "Choose a repository";

export function useMemberRepository(taskId: string): MemberRepository {
  const matched = usePickUpRepo(taskId);
  const repos = useRepos();
  const addRepo = useAddRepo();
  const [chosen, setChosen] = useState<Pick<Repo, "id" | "name"> | null>(null);
  const [open, setOpen] = useState(false);
  const settled = matched.data?.settled === true;
  const own = matched.data?.repo ?? null;
  const repo = settled ? own : (chosen ?? own);

  const add = (): void => {
    addRepo.mutate(undefined, {
      onSuccess: (added) => {
        if (added !== null) {
          setChosen(added);
        }
      },
      onError: (error) => {
        notifyFailure(error, "REPO.NOT_ADDED");
      },
    });
  };

  return {
    repo,
    unknown: repo === null && !matched.isPending,
    ask: () => {
      setOpen(true);
    },
    menu: settled ? null : (
      <RepositoryMenu
        repos={repos}
        lastRepo={null}
        chosen={repo?.id ?? null}
        onChoose={(repoId) => {
          setChosen(repos.data?.repos.find(({ id }) => id === repoId) ?? null);
        }}
        onAdd={add}
        placeholder={CHOOSE}
        opened={{ open, onOpenChange: setOpen }}
      />
    ),
  };
}
