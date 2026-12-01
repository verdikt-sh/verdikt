import { Archive } from "lucide-react";

import { CreatorAvatar } from "~/components/creator-avatar";
import { ReadOnlyBadge } from "~/components/read-only-badge";
import { Badge } from "~/components/ui/badge";

export function MemberOwner({
  name,
  archived = false,
  readOnly = true,
}: {
  name: string;
  archived?: boolean;
  readOnly?: boolean;
}) {
  return (
    <div className="mb-4 flex items-center gap-2 text-row">
      <CreatorAvatar name={name} size="sm" />
      <span className="font-medium">{name}</span>
      {readOnly && <ReadOnlyBadge />}
      {archived && (
        <Badge variant="hint">
          <Archive aria-hidden="true" />
          Archived
        </Badge>
      )}
    </div>
  );
}
