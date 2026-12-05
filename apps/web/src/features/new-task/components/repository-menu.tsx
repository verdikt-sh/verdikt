import type { RepoList } from "@repo/sdk";
import { FolderGit2 } from "lucide-react";

import { ChoiceMenu } from "~/components/choice-menu";
import {
  type Loaded,
  placeholderOf,
  REPOS_LOAD,
  retryOf,
} from "~/features/new-task/lib/composer";

type RepositoryMenuProps = {
  repos: Loaded & { data: RepoList | undefined };
  lastRepo: string | null;
  chosen: string | null;
  onChoose: (repoId: string) => void;
  onAdd: () => void;
};

const ADD_REPOSITORY = "Add a repository…";
const NO_REPOSITORY = "No repository";
const LAST_USED = "Last used";

export function RepositoryMenu({
  repos,
  lastRepo,
  chosen,
  onChoose,
  onAdd,
}: RepositoryMenuProps) {
  return (
    <ChoiceMenu
      label="Repository"
      icon={<FolderGit2 aria-hidden="true" />}
      placeholder={
        repos.data === undefined
          ? placeholderOf(repos, REPOS_LOAD)
          : NO_REPOSITORY
      }
      choices={(repos.data?.repos ?? []).map((candidate) => ({
        value: candidate.id,
        label: candidate.name,
        description: candidate.id === lastRepo ? LAST_USED : null,
      }))}
      chosen={chosen}
      onChoose={onChoose}
      extras={[
        ...retryOf(repos, REPOS_LOAD.failed),
        { label: ADD_REPOSITORY, onSelect: onAdd },
      ]}
    />
  );
}
