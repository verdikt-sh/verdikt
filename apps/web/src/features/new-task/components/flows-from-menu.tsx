import { BuildingComplex, FolderGit2, User } from "lucide-react";
import type { RefObject } from "react";

import { ChoiceMenu } from "~/components/choice-menu";
import { useAddRepository } from "~/features/new-task/hooks/use-add-repository";
import type { useFlowsFrom } from "~/features/new-task/hooks/use-flows-from";
import {
  placeholderOf,
  REPOS_LOAD,
  retryOf,
} from "~/features/new-task/lib/composer";
import type { Choice } from "~/lib/choices";

const PERSONAL: Choice<string> = {
  value: "personal",
  label: "Personal",
  description: "Your own flows, for any repository",
};

const ORGANISATION = "organisation";

const ICONS = {
  repository: FolderGit2,
  personal: User,
  organisation: BuildingComplex,
} as const;

export function flowsFromName({
  from,
  chosen,
  organisation,
}: Pick<
  ReturnType<typeof useFlowsFrom>,
  "from" | "chosen" | "organisation"
>): string {
  const names = {
    repository: chosen.repo?.name ?? "",
    personal: PERSONAL.label,
    organisation: organisation ?? "Organisation",
  };
  return names[from];
}

export function FlowsFromMenu({
  read,
  filter,
}: {
  read: ReturnType<typeof useFlowsFrom>;
  filter: RefObject<HTMLInputElement | null>;
}) {
  const { from, chosen, organisation, choose, chooseRepo } = read;
  const { repos, repo } = chosen;
  const addRepository = useAddRepository((repoId) => {
    chooseRepo(repoId);
    filter.current?.focus();
  });
  const Icon = ICONS[from];
  const shared: Choice<string> = {
    value: ORGANISATION,
    label: flowsFromName({ ...read, from: "organisation" }),
    description: "Shared by your organisation, for any repository",
  };
  return (
    <ChoiceMenu
      label="Flows from"
      focusOnceChosen={filter}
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
        ...(organisation === null && from !== "organisation" ? [] : [shared]),
      ]}
      chosen={from === "repository" ? (repo?.id ?? null) : from}
      onChoose={(value) => {
        if (value === "personal" || value === "organisation") {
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
