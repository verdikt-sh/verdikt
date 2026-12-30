import type { RunsOfTasks } from "@repo/sdk";
import { automationStampOf } from "@repo/sdk/automation-title";
import { Link, useSearch } from "@tanstack/react-router";
import { Fragment } from "react";

import { useAnyAgentLaunchBlock } from "~/api/agent.queries";
import { useRunOfTask } from "~/api/automation.queries";
import { useSessionsBeingRestored } from "~/api/session.mutations";
import { useTasksBeingRestored } from "~/api/task.mutations";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { RestoreButton, type RestoredKind } from "~/components/restore-button";
import { useShownSpace } from "~/hooks/use-current-organisation";
import {
  type RestoreTarget,
  sessionRestoreTarget,
  useRestore,
} from "~/hooks/use-restore";
import {
  type RestoredArchivedConversation,
  useRestoreArchivedConversation,
} from "~/hooks/use-restore-archived-conversation";
import { archivedTaskLink } from "~/lib/archived-link";
import { keptArchivedSearch } from "~/lib/archived-place";
import { cn } from "~/lib/cn";

type Named = { id: string; title: string };

export type ArchivedItem =
  | { kind: "task" | "checkout"; task: Named }
  | { kind: "conversation"; conversation: RestoredArchivedConversation }
  | { kind: "session"; task: Named; session: Named };

type ArchivedHeaderProps = {
  item: ArchivedItem;
  within?: Named;
  title: string;
  mono?: boolean;
};

const CRUMB =
  "rounded-sm text-intro-muted outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50";

const SHORT_CRUMB = cn(CRUMB, "shrink-0");

function taskIdOf(item: ArchivedItem): string {
  return item.kind === "conversation" ? item.conversation.id : item.task.id;
}

function AutomationCrumb({ run }: { run: RunsOfTasks["runs"][number] }) {
  if (run.automationRemoved) {
    return (
      <span className="min-w-6 shrink-8 truncate text-intro-muted">
        {run.automationName}
      </span>
    );
  }
  return (
    <Link
      to="/automations/$automationId"
      params={{ automationId: run.automationId }}
      className={cn(CRUMB, "min-w-6 shrink-8 truncate")}
    >
      {run.automationName}
    </Link>
  );
}

function Separator() {
  return (
    <span
      aria-hidden="true"
      className="shrink-0 text-intro-muted text-muted-foreground/50"
    >
      /
    </span>
  );
}

function restoredIdOf(item: ArchivedItem): string {
  switch (item.kind) {
    case "task":
    case "checkout":
      return item.task.id;
    case "conversation":
      return item.conversation.id;
    case "session":
      return item.session.id;
  }
}

function targetOf(
  item: Exclude<ArchivedItem, { kind: "conversation" }>,
): RestoreTarget {
  return item.kind === "session"
    ? sessionRestoreTarget(item.task, item.session)
    : { kind: "task", taskId: item.task.id, title: item.task.title };
}

function ItemRestore({ item }: { item: ArchivedItem }) {
  const restore = useRestore();
  const restoreConversation = useRestoreArchivedConversation();
  const blockReason = useAnyAgentLaunchBlock();
  const underWay = [...useTasksBeingRestored(), ...useSessionsBeingRestored()];
  const kind: RestoredKind = item.kind;
  return (
    <RestoreButton
      kind={kind}
      blockReason={blockReason}
      underWay={underWay.includes(restoredIdOf(item))}
      onRestore={() => {
        if (item.kind === "conversation") {
          restoreConversation(item.conversation);
          return;
        }
        restore(targetOf(item));
      }}
    />
  );
}

export function ArchivedHeader({
  item,
  within,
  title,
  mono = false,
}: ArchivedHeaderProps) {
  const run = useRunOfTask(taskIdOf(item));
  const space = useShownSpace();
  const fromHistory = useSearch({
    strict: false,
    select: ({ from }) => from === "automation",
  });
  const stamp = run ? automationStampOf(new Date(run.namedAt)) : null;
  const crumbs = [
    fromHistory && run ? (
      <Link key="automations" to="/automations" className={SHORT_CRUMB}>
        Automations
      </Link>
    ) : (
      <Link
        key="archived"
        to="/archived"
        search={keptArchivedSearch(space.current)}
        className={SHORT_CRUMB}
      >
        Archived
      </Link>
    ),
    ...(run ? [<AutomationCrumb key="automation" run={run} />] : []),
    ...(within === undefined
      ? []
      : [
          <Link
            key="task"
            {...archivedTaskLink(within.id)}
            className={cn(CRUMB, "min-w-6 shrink-8 truncate")}
          >
            {stamp ?? within.title}
          </Link>,
        ]),
  ];
  return (
    <>
      <HeaderPortal slot="title">
        {run !== undefined && (
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-1.5"
          >
            {crumbs.map((crumb) => (
              <Fragment key={crumb.key}>
                {crumb}
                <Separator />
              </Fragment>
            ))}
            <span
              aria-current="page"
              className={cn(
                "min-w-0 truncate text-item-title",
                mono && "font-mono",
              )}
            >
              {within === undefined ? (stamp ?? title) : title}
            </span>
          </nav>
        )}
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <ItemRestore item={item} />
      </HeaderPortal>
    </>
  );
}
