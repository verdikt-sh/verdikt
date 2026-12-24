import type { FlowEntry } from "@repo/sdk";

import { LocalCopyBadge } from "~/components/local-copy-badge";
import { Badge } from "~/components/ui/badge";

export function FlowStateBadge({
  flow,
}: {
  flow: Pick<FlowEntry, "isNew" | "local">;
}) {
  return flow.isNew ? (
    <Badge
      variant="yours"
      title="Written in Verdikt and not launched yet: nothing is pushed."
    >
      New
    </Badge>
  ) : (
    <LocalCopyBadge local={flow.local} />
  );
}
