import type { SyncAnnouncement as Counts } from "@repo/sdk";
import { CloudUpload } from "lucide-react";
import { useId } from "react";

import { Card } from "~/components/ui/card";
import { formatSyncAnnouncement } from "~/lib/sync-counts";

type SyncAnnouncementProps = {
  counts: Counts | null;
  organisation: string | null;
};

const SOME_ORGANISATION = "the organization";

export function SyncAnnouncement({
  counts,
  organisation,
}: SyncAnnouncementProps) {
  const titleId = useId();
  return (
    <Card
      tone="info"
      size="list"
      edge="border"
      role="note"
      aria-labelledby={titleId}
    >
      <div className="flex items-start gap-3 px-3.5 py-3 text-row">
        <CloudUpload
          aria-hidden="true"
          className="mt-px size-4 shrink-0 text-info"
        />
        <div className="min-w-0">
          <div id={titleId} className="font-medium">
            Connecting shares what is already on this device
          </div>
          <div className="mt-0.5 text-row-muted">
            {formatSyncAnnouncement(counts, organisation ?? SOME_ORGANISATION)}
          </div>
        </div>
      </div>
    </Card>
  );
}
