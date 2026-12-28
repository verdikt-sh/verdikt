import type { Label } from "@repo/sdk/label";

import { LabelChip } from "~/components/label-chip";

export function LabelChips({ labels }: { labels: readonly Label[] }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {labels.map((label) => (
        <LabelChip key={label.key} label={label} readOnly />
      ))}
    </span>
  );
}
