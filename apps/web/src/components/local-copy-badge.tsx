import type { LocalCopy } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";

export function LocalCopyBadge({ local }: { local: LocalCopy | null }) {
  if (local === null) {
    return null;
  }
  return local.only ? (
    <Badge
      variant="caution"
      title="Not on the base ref yet: only this working tree has it."
    >
      Local draft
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
