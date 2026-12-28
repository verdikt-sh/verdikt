import type { NewFlowLevel, Repo } from "@repo/sdk";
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
import { FlowsBreadcrumb } from "~/features/flows/components/flows-breadcrumb";
import { PlaceField } from "~/features/flows/components/new-flow-fields";
import {
  EMPTY_DRAFT,
  type NewFlowDraft,
  NewFlowForm,
} from "~/features/flows/components/new-flow-form";
import { useWritingAgent } from "~/hooks/use-writing-agent";
import { chosenRepoOf } from "~/lib/chosen-repo";
import { MESSAGES } from "~/lib/messages";

const NO_REPOS: readonly Repo[] = [];

function NewFlowBody() {
  const asked = useSearch({
    from: "/_app/flows/new/",
    select: (search) => search.repo ?? null,
  });
  const list = useRepos();
  const preferences = usePreferences();
  const [level, setLevel] = useState<NewFlowLevel>("project");
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<NewFlowDraft>(EMPTY_DRAFT);
  if (list.isPending || preferences.isPending) {
    return <LoadingIndicator />;
  }
  const repos = list.data?.repos ?? NO_REPOS;
  const repo =
    level === "personal"
      ? null
      : (repos.find(({ id }) => id === (picked ?? asked)) ??
        chosenRepoOf(repos, preferences.data?.lastRepo ?? null));
  const place = <PlaceField level={level} onLevel={setLevel} />;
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
          <div className="py-16">
            <NoRepository what="Flows" />
          </div>
        )}
      </>
    );
  }
  return (
    <NewFlowForm
      place={{ level, repo }}
      draft={draft}
      onDraft={(change) => {
        setDraft((kept) => ({ ...kept, ...change }));
      }}
    >
      {place}
      {repo !== null && (
        <RepositoryField repos={repos} repo={repo} onRepo={setPicked} />
      )}
    </NewFlowForm>
  );
}

function describedBy(agentName: string | null): string {
  return agentName === null
    ? "Write its file, then open it like any other flow."
    : `Say what the flow should do. ${agentName} writes the file, then you open it like any other flow.`;
}

export function NewFlowContainer() {
  const { agent, none } = useWritingAgent();
  return (
    <main
      aria-label="New flow"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <FlowsBreadcrumb here="New flow" />
      </HeaderPortal>
      <div className="mx-auto flex w-full max-w-156 flex-col gap-6 px-6 pt-10 pb-16">
        <PageHeader
          scale="view"
          title="New flow"
          description={describedBy(
            none ? null : (agent?.shortLabel ?? "An agent"),
          )}
        />
        <NewFlowBody />
      </div>
    </main>
  );
}
