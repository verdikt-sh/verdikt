import { Layers } from "lucide-react";

import { formatCount } from "~/lib/count";
import type { VersionedDocument } from "~/lib/document-versions";
import { formatCounted, type Noun } from "~/lib/format";

const VERSION: Noun = { one: "version", other: "versions" };

export function VersionMark({
  document: { versions },
}: {
  document: VersionedDocument;
}) {
  if (versions.length < 2) return null;
  const count = formatCounted(versions.length, VERSION);
  return (
    <span
      role="img"
      aria-label={count}
      title={count}
      data-slot="version-mark"
      className="flex shrink-0 items-center gap-0.5 text-detail-muted tabular-nums"
    >
      <Layers aria-hidden="true" className="size-3" />
      {formatCount(versions.length)}
    </span>
  );
}
