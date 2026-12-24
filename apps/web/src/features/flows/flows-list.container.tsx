import { Link } from "@tanstack/react-router";
import { FolderPlus, Plus } from "lucide-react";

import { useFlowGroups } from "~/api/flow.queries";
import { useOrganisationPluginRefresh } from "~/api/organisation-plugin.mutations";
import { useRepos } from "~/api/repo.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button, buttonVariants } from "~/components/ui/button";
import { Stage } from "~/components/ui/stage";
import { FlowGroup } from "~/features/flows/components/flow-group";
import { NoRepository } from "~/features/flows/components/no-repository";
import { useConnectRepo } from "~/hooks/use-connect-repo";
import { MESSAGES } from "~/lib/messages";
import { formatCount } from "~/lib/number-format";

function FlowGroups() {
  const { groups, failed } = useFlowGroups();
  const repos = useRepos().data?.repos ?? [];
  if (groups === null) {
    return failed ? (
      <div className="px-4 py-3">
        <ErrorLine id="flows-error" text={MESSAGES["FLOWS.NOT_LOADED"].text} />
      </div>
    ) : (
      <LoadingIndicator />
    );
  }
  if (groups.length === 0) {
    return (
      <Stage>
        <NoRepository />
      </Stage>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-10">
      {groups.map((group) => (
        <FlowGroup
          key={`${group.kind}:${group.repoPath ?? ""}`}
          group={group}
          repoId={repos.find(({ root }) => root === group.repoPath)?.id ?? null}
        />
      ))}
    </div>
  );
}

function FlowCount() {
  const { groups } = useFlowGroups();
  if (groups === null) {
    return null;
  }
  const count = groups.reduce((total, group) => total + group.flows.length, 0);
  return (
    <span className="text-count-muted tabular-nums">{formatCount(count)}</span>
  );
}

export function FlowsListContainer() {
  useOrganisationPluginRefresh();
  const connect = useConnectRepo();
  return (
    <main
      aria-label="Flows"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">Flows</HeaderTitle>
        <FlowCount />
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <Button variant="ghost" size="sm" onClick={connect}>
          <FolderPlus aria-hidden="true" data-icon="inline-start" />
          Add repository
        </Button>
        <Link
          to="/flows/new"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Plus aria-hidden="true" />
          New flow
        </Link>
      </HeaderPortal>
      <FlowGroups />
    </main>
  );
}
