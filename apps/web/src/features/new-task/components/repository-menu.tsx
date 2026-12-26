import type { RepoList } from "@repo/sdk";
import { FolderGit2 } from "lucide-react";

import { ChoiceMenu } from "~/components/choice-menu";
import { StartFromItem } from "~/features/new-task/components/start-from-item";
import {
  type StartFrom,
  useLoadedStartName,
} from "~/features/new-task/hooks/use-start-branch";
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
  placeholder?: string;
  start?: StartFrom | null;
  opened?: React.ComponentProps<typeof ChoiceMenu>["opened"];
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
  placeholder = NO_REPOSITORY,
  start = null,
  opened,
}: RepositoryMenuProps) {
  const startName = useLoadedStartName(start);
  return (
    <ChoiceMenu
      label="Repository"
      icon={<FolderGit2 aria-hidden="true" />}
      placeholder={
        repos.data === undefined
          ? placeholderOf(repos, REPOS_LOAD)
          : placeholder
      }
      choices={(repos.data?.repos ?? []).map((candidate) => ({
        value: candidate.id,
        label: candidate.name,
        description: candidate.id === lastRepo ? LAST_USED : null,
      }))}
      chosen={chosen}
      onChoose={onChoose}
      detail={startName}
      submenu={start === null ? null : <StartFromItem start={start} />}
      {...(opened !== undefined && { opened })}
      extras={[
        ...retryOf(repos, REPOS_LOAD.failed),
        { label: ADD_REPOSITORY, onSelect: onAdd },
      ]}
    />
  );
}
