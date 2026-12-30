import type { Repo, ToolLevel } from "@repo/sdk";
import { useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { usePreferences } from "~/api/preference.queries";
import { useRepos } from "~/api/repo.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageHeader } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { NoRepository } from "~/components/no-repository";
import { RepositoryField } from "~/components/repository-field";
import { ToolPlaceField } from "~/features/tools/components/new-tool-fields";
import {
  type NewToolDraft,
  newToolDraft,
  NewToolForm,
} from "~/features/tools/components/new-tool-form";
import { ToolsBreadcrumb } from "~/features/tools/components/tools-breadcrumb";
import { useWritingAgent } from "~/hooks/use-writing-agent";
import { chosenRepoOf } from "~/lib/chosen-repo";
import { MESSAGES } from "~/lib/messages";

const NO_REPOS: readonly Repo[] = [];

function NewToolBody() {
  const asked = useSearch({ from: "/_app/flows/tools/new/" });
  const list = useRepos();
  const preferences = usePreferences();
  const [level, setLevel] = useState<ToolLevel>(asked.where ?? "project");
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<NewToolDraft>(() =>
    newToolDraft(asked.notifier === true),
  );
  if (list.isPending || preferences.isPending) {
    return <LoadingIndicator />;
  }
  const repos = list.data?.repos ?? NO_REPOS;
  const repo =
    repos.find(({ id }) => id === (picked ?? asked.repo)) ??
    chosenRepoOf(repos, preferences.data?.lastRepo ?? null);
  const place = <ToolPlaceField level={level} repo={repo} onLevel={setLevel} />;
  if (level === "project" && repo === null) {
    return (
      <>
        {place}
        {list.isError ? (
          <ErrorLine
            id="repos-error"
            text={MESSAGES["REPOS.NOT_LOADED"].text}
          />
        ) : (
          <NoRepository what="Tools" />
        )}
      </>
    );
  }
  return (
    <NewToolForm
      level={level}
      repo={level === "personal" ? null : repo}
      draft={draft}
      onDraft={(change) => {
        setDraft((kept) => ({ ...kept, ...change }));
      }}
    >
      {place}
      {level === "project" && repo !== null && repos.length > 1 && (
        <RepositoryField repos={repos} repo={repo} onRepo={setPicked} />
      )}
    </NewToolForm>
  );
}

function describedBy(agentName: string | null): string {
  return agentName === null
    ? "Write its script, then run it like any other tool."
    : `Say what the script should do. ${agentName} writes it, then you run it like any other tool.`;
}

export function NewToolContainer() {
  const { agent, none } = useWritingAgent();
  return (
    <main
      aria-label="New tool"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <ToolsBreadcrumb here="New tool" />
      </HeaderPortal>
      <div className="mx-auto flex w-full max-w-156 flex-col gap-6 px-6 pt-10 pb-16">
        <PageHeader
          scale="view"
          title="New tool"
          description={describedBy(
            none ? null : (agent?.shortLabel ?? "An agent"),
          )}
        />
        <NewToolBody />
      </div>
    </main>
  );
}
