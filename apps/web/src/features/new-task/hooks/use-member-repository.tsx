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
  newWorktree: boolean;
  ask: () => void;
  menu: React.ReactNode;
};

const CHOOSE = "Choose a repository";

export function useMemberRepository(taskId: string): MemberRepository {
  const matched = usePickUpRepo(taskId);
  const repos = useRepos();
  const addRepo = useAddRepo();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const settled = matched.data?.settled === true;
  const own = matched.data?.repo ?? null;
  const chosen = repos.data?.repos.find(({ id }) => id === chosenId) ?? null;
  const repo = settled ? own : (chosen ?? own);

  const add = (): void => {
    addRepo.mutate(undefined, {
      onSuccess: (added) => {
        if (added !== null) {
          setChosenId(added.id);
        }
      },
      onError: (error) => {
        notifyFailure(error, "REPO.NOT_ADDED");
      },
    });
  };

  return {
    repo,
    unknown: repo === null && matched.isSuccess,
    newWorktree: !settled,
    ask: () => {
      setOpen(true);
    },
    menu: settled ? null : (
      <RepositoryMenu
        repos={repos}
        lastRepo={null}
        chosen={repo?.id ?? null}
        onChoose={setChosenId}
        onAdd={add}
        placeholder={CHOOSE}
        opened={{ open, onOpenChange: setOpen }}
      />
    ),
  };
}
