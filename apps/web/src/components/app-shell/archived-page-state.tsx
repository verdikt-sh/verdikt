import type { ArchivedTaskView } from "@repo/sdk/archive";
import { Navigate } from "@tanstack/react-router";
import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";

import { useArchivedTask } from "~/api/archive.queries";
import type { ArchivedItem } from "~/components/app-shell/archived-header";
import { OtherSpacePage } from "~/components/app-shell/other-space-page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import { Stage } from "~/components/ui/stage";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { MESSAGES } from "~/lib/messages";

export function ArchivedNote({
  text,
  busy = false,
  onRetry,
}: {
  text: string;
  busy?: boolean;
  onRetry?: () => void;
}) {
  return (
    <Stage>
      <p
        role="status"
        className="flex items-center justify-center gap-2 px-8 text-center text-row-muted"
      >
        {busy && <UploadingSpinner className="size-3.5" />}
        <span className="min-w-0">{text}</span>
      </p>
      {onRetry !== undefined && (
        <div className="mt-3 flex justify-center">
          <Button size="sm" variant="outline" onClick={onRetry}>
            <RotateCw aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}
    </Stage>
  );
}

export function taskItemOf({
  id,
  title,
  files,
}: ArchivedTaskView): ArchivedItem {
  return {
    kind: files === "checkout" ? "checkout" : "task",
    task: { id, title },
  };
}

export function WithArchivedTask({
  taskId,
  restored,
  children,
}: {
  taskId: string;
  restored?: ReactNode;
  children: (task: ArchivedTaskView) => ReactNode;
}) {
  const read = useArchivedTask(taskId);
  const space = useShownSpace();
  if (read.data === undefined || (read.data !== null && space.isPending)) {
    return read.isError ? (
      <ArchivedNote text={MESSAGES["ARCHIVED.TASK_NOT_LOADED"].text} />
    ) : (
      <LoadingIndicator />
    );
  }
  if (read.data === null) {
    return (
      restored ?? <Navigate to="/tasks/$taskId" params={{ taskId }} replace />
    );
  }
  return read.data.orgId === space.current ? (
    children(read.data)
  ) : (
    <OtherSpacePage what="archived task" space={read.data.orgId} />
  );
}
