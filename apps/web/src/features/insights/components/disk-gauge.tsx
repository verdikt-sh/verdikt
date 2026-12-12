import type { InsightsDisk } from "@repo/sdk";

import { Progress } from "~/components/ui/progress";
import { formatStoredBytes } from "~/lib/format";

export function DiskGauge({ disk: { total, free } }: { disk: InsightsDisk }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
      <Progress
        aria-label="Used on the server's disk"
        value={total === 0 ? 0 : ((total - free) / total) * 100}
        className="w-24 shrink-0"
      />
      <span className="text-item-detail-muted">
        {formatStoredBytes(free)} free on the server's disk of{" "}
        {formatStoredBytes(total)}
      </span>
    </div>
  );
}
