import type { ToolGroups } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { FileTerminal, Plus } from "lucide-react";
import { useState } from "react";

import { useLastToolRuns, useToolGroups } from "~/api/tool.queries";
import { FlowsTabs } from "~/components/app-shell/flows-tabs";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { NoRepository } from "~/components/no-repository";
import { buttonVariants } from "~/components/ui/button";
import { Empty } from "~/components/ui/empty";
import { Stage } from "~/components/ui/stage";
import { ToolGroup } from "~/features/tools/components/tool-group";
import { MESSAGES } from "~/lib/messages";
import { listedToolsOf } from "~/lib/tool-ref";

function NoTool() {
  return (
    <Stage>
      <div className="flex flex-col items-center gap-5 px-8">
        <Empty
          frame="none"
          icon={<FileTerminal aria-hidden="true" className="size-4" />}
          title="No tool yet"
        >
          A tool is one script your agents, your flows and you can run. Say what
          it should do and an agent writes it.
        </Empty>
        <Link to="/flows/tools/new" className={buttonVariants({ size: "sm" })}>
          <Plus aria-hidden="true" data-icon="inline-start" />
          New tool
        </Link>
      </div>
    </Stage>
  );
}

function Groups({ groups }: { groups: ToolGroups }) {
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const lastRuns = useLastToolRuns();
  const listed = listedToolsOf(groups);
  const first = listed[0]?.repoId ?? null;
  if (listed.length === 0) {
    return groups.groups.length === 0 ? (
      <Stage>
        <NoRepository what="Tools" />
      </Stage>
    ) : (
      <NoTool />
    );
  }
  return (
    <div ref={setScroller} className="min-h-0 flex-1 overflow-y-auto pb-10">
      {groups.groups.map(({ repoId, repoName }) => (
        <ToolGroup
          key={repoId}
          id={repoId}
          title={repoName}
          path=".verdikt/tools"
          tools={listed.filter((tool) => tool.repoId === repoId)}
          none="No tool yet."
          first={{ repo: repoId }}
          lastRuns={lastRuns}
          hasHeader={repoId === first}
          scrollParent={scroller}
        />
      ))}
      <ToolGroup
        id="personal"
        title="Personal"
        path="~/.verdikt/tools"
        tools={listed.filter((tool) => tool.repoId === null)}
        none="No tool of your own yet. The ones you keep here run in all your repositories."
        first={{ where: "personal" }}
        lastRuns={lastRuns}
        hasHeader={first === null}
        scrollParent={scroller}
      />
    </div>
  );
}

function ShownTools() {
  const { groups, failed } = useToolGroups();
  if (groups !== null) return <Groups groups={groups} />;
  return failed ? (
    <div className="px-4 py-3">
      <ErrorLine id="tools-error" text={MESSAGES["TOOLS.NOT_LOADED"].text} />
    </div>
  ) : (
    <LoadingIndicator />
  );
}

export function ToolsListContainer() {
  return (
    <main
      aria-label="Tools"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">Flows</HeaderTitle>
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <Link
          to="/flows/tools/new"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Plus aria-hidden="true" />
          New tool
        </Link>
      </HeaderPortal>
      <FlowsTabs shown="tools">
        <ShownTools />
      </FlowsTabs>
    </main>
  );
}
