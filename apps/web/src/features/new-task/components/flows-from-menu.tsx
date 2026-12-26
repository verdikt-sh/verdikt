import { FolderGit2, User } from "lucide-react";
import type { RefObject } from "react";

import { ChoiceMenu } from "~/components/choice-menu";
import { StartFromItem } from "~/features/new-task/components/start-from-item";
import type { useFlowsFrom } from "~/features/new-task/hooks/use-flows-from";
import { useStartBranch } from "~/features/new-task/hooks/use-start-branch";
import {
  placeholderOf,
  REPOS_LOAD,
  retryOf,
} from "~/features/new-task/lib/composer";
import { useConnectRepo } from "~/hooks/use-connect-repo";
import type { Choice } from "~/lib/choices";

const PERSONAL: Choice<string> = {
  value: "personal",
  label: "Personal",
  description: "Your own flows, for any repository",
};

const ICONS = {
  repository: FolderGit2,
  personal: User,
} as const;

export function flowsFromName({
  from,
  chosen,
}: Pick<ReturnType<typeof useFlowsFrom>, "from" | "chosen">): string {
  return from === "personal" ? PERSONAL.label : (chosen.repo?.name ?? "");
}

export function FlowsFromMenu({
  read,
  filter,
}: {
  read: ReturnType<typeof useFlowsFrom>;
  filter: RefObject<HTMLInputElement | null>;
}) {
  const { from, chosen, choose, chooseRepo } = read;
  const { repos, repo } = chosen;
  const addRepository = useConnectRepo(({ id }) => {
    chooseRepo(id);
    filter.current?.focus();
  });
  const start = useStartBranch(from === "repository" ? repo : null);
  const Icon = ICONS[from];
  return (
    <ChoiceMenu
      label="Flows from"
      focusOnceChosen={filter}
      detail={start?.chosen?.name ?? null}
      submenu={start === null ? null : <StartFromItem start={start} />}
      icon={<Icon aria-hidden="true" />}
      placeholder={
        repos.data === undefined
          ? placeholderOf(repos, REPOS_LOAD)
          : "No repository"
      }
      choices={[
        ...(repos.data?.repos ?? []).map(({ id, name }) => ({
          value: id,
          label: name,
          description: null,
        })),
        PERSONAL,
      ]}
      chosen={from === "repository" ? (repo?.id ?? null) : from}
      onChoose={(value) => {
        if (value === "personal") {
          choose(value);
        } else {
          chooseRepo(value);
        }
      }}
      extras={[
        ...retryOf(repos, REPOS_LOAD.failed),
        { label: "Add a repository…", onSelect: addRepository },
      ]}
    />
  );
}
