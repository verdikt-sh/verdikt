import { DatabaseBackup } from "lucide-react";

import { Card } from "~/components/ui/card";
import { formatDay } from "~/lib/date-format";

type RestoredCardProps = {
  organisation: string;
  at: string;
};

export function RestoredCard({ organisation, at }: RestoredCardProps) {
  const title = `${organisation} was restored from a backup`;
  return (
    <Card
      size="list"
      edge="border"
      role="note"
      aria-label={title}
      className="mb-6"
    >
      <div className="flex items-start gap-2.5 px-4 py-3.5 text-body">
        <DatabaseBackup
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0">
          <p className="font-medium wrap-anywhere">{title}</p>
          <p className="mt-1 text-note-muted">
            On {formatDay(Date.parse(at))}, this device sent its work again. A
            colleague&apos;s work since the backup may be missing until they
            open Verdikt.
          </p>
        </div>
      </div>
    </Card>
  );
}
