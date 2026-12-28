import { automationStampOf } from "@repo/sdk/automation-title";
import { FolderGit2 } from "lucide-react";

import { AutomationsBreadcrumb } from "~/components/automations-breadcrumb";
import type { TaskAutomation } from "~/hooks/use-task-automation";

type TaskBreadcrumbProps = {
  repoName: string;
  title: string;
  startedBy: TaskAutomation | null;
};

export function TaskBreadcrumb({
  repoName,
  title,
  startedBy,
}: TaskBreadcrumbProps) {
  if (startedBy !== null) {
    return (
      <AutomationsBreadcrumb
        automation={startedBy}
        here={automationStampOf(new Date(startedBy.namedAt))}
      />
    );
  }
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <span className="flex shrink-0 items-center gap-1.5 text-intro-muted">
        <FolderGit2 aria-hidden="true" className="size-3.5" />
        <span className="@max-lg/header:sr-only">{repoName}</span>
      </span>
      <span
        aria-hidden="true"
        className="shrink-0 text-intro-muted text-muted-foreground/50"
      >
        /
      </span>
      <span title={title} className="truncate text-item-title">
        {title}
      </span>
    </nav>
  );
}
