import { Card } from "~/components/ui/card";
import { Progress } from "~/components/ui/progress";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { formatPercent } from "~/lib/format";
import { formatCount } from "~/lib/number-format";
import { formatDocuments, formatTasks } from "~/lib/sync-counts";
import { SYNC_STATUS_LABELS } from "~/lib/sync-status-labels";

type Sent = { sent: number; total: number };

type UploadCardProps = {
  organisation: string;
  again: boolean;
  tasks: Sent;
  documents: Sent;
  percent: number;
};

export function UploadCard({
  organisation,
  again,
  tasks,
  documents,
  percent,
}: UploadCardProps) {
  const title = again
    ? `Sending your work to ${organisation} again`
    : `Uploading your work to ${organisation}`;
  const nothingCounted = tasks.total + documents.total === 0;
  return (
    <Card
      size="list"
      edge="border"
      role="status"
      aria-label={SYNC_STATUS_LABELS.uploading}
      className="mb-6"
    >
      <div className="px-4 py-3.5">
        <div className="flex items-center gap-2.5 text-body">
          <UploadingSpinner className="size-4 text-muted-foreground" />
          <span className="min-w-0 font-medium wrap-anywhere">{title}</span>
          <span className="ml-auto text-row-muted tabular-nums">
            {formatPercent(percent / 100)}
          </span>
        </div>
        <Progress value={percent} aria-label={title} className="mt-3" />
        <p className="mt-2.5 text-note-muted">
          {again &&
            "Its server was restored from a backup, so this device sends it what it holds. "}
          {!(again && nothingCounted) && (
            <span className="tabular-nums">
              {formatCount(tasks.sent)} of {formatTasks(tasks.total)} ·{" "}
              {formatCount(documents.sent)} of{" "}
              {formatDocuments(documents.total)}, with their comments.
            </span>
          )}{" "}
          Keep working: everything is written to this device first.
        </p>
      </div>
    </Card>
  );
}
