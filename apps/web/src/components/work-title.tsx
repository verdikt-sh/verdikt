import { automationStampOf } from "@repo/sdk/automation-title";
import { Link } from "@tanstack/react-router";

import { HeaderTitle } from "~/components/app-shell/page";
import { AutomationCrumbs } from "~/components/automations-breadcrumb";
import { useTaskAutomation } from "~/hooks/use-task-automation";
import { cn } from "~/lib/cn";

type WorkTitleProps = {
  taskId: string;
  title: string;
  tone?: "title" | "muted";
  last?: boolean;
};

const TONE_CLASSES = {
  title: "text-item-title hover:underline hover:underline-offset-4",
  muted: "text-intro-muted hover:text-foreground",
} as const;

export function WorkTitle({
  taskId,
  title,
  tone = "title",
  last = false,
}: WorkTitleProps) {
  const startedBy = useTaskAutomation(taskId);
  const link = (
    <Link
      to="/tasks/$taskId"
      params={{ taskId }}
      title={`Open the task: ${title}`}
      className={cn(
        "app-no-drag min-w-0 truncate rounded-sm",
        TONE_CLASSES[startedBy === null || last ? tone : "muted"],
      )}
    >
      {startedBy === null
        ? title
        : automationStampOf(new Date(startedBy.namedAt))}
    </Link>
  );
  return startedBy === null ? (
    link
  ) : (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <AutomationCrumbs automation={startedBy} below />
      {link}
    </nav>
  );
}

export function WorkHere({
  taskId,
  children,
}: {
  taskId: string;
  children: React.ReactNode;
}) {
  const isRun = useTaskAutomation(taskId) !== null;
  return (
    <HeaderTitle tone={isRun ? "current" : "muted"}>{children}</HeaderTitle>
  );
}
