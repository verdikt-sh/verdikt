import type { FlowSummary } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";

export function FlowVersionBadge({
  flow,
}: {
  flow: Pick<FlowSummary, "local" | "deletedLocally">;
}) {
  if (flow.deletedLocally) {
    return (
      <Badge
        variant="caution"
        title="You deleted this flow on this computer. It is still on the main branch of the remote, and runs from there until you push."
      >
        Deleted locally
      </Badge>
    );
  }
  if (flow.local === null || flow.local.outdated) {
    return null;
  }
  return flow.local.only ? (
    <Badge
      variant="yours"
      title="Only on this computer: not on the main branch of the remote yet."
    >
      New
    </Badge>
  ) : (
    <Badge
      variant="caution"
      title="This working tree differs from the base ref: New task runs the base unless you pick the branch of your checkout."
    >
      local changes
    </Badge>
  );
}
