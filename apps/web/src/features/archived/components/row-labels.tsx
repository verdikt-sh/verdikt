import type { LabelledTask } from "@repo/sdk";
import { labelText } from "@repo/sdk/label";

import { LabelChip } from "~/components/label-chip";
import { formatCount } from "~/lib/number-format";

type RowLabelsProps = { labels: LabelledTask["labels"] };

const CHIPS_SHOWN = 2;

export function RowLabels({ labels }: RowLabelsProps) {
  const hidden = labels.slice(CHIPS_SHOWN);
  return labels.length === 0 ? null : (
    <span className="hidden max-w-1/2 min-w-0 shrink-0 items-center gap-1.5 @lg:flex">
      {labels.slice(0, CHIPS_SHOWN).map((label) => (
        <LabelChip key={label.key} label={label} readOnly />
      ))}
      {hidden.length > 0 && (
        <span
          title={hidden.map(labelText).join(", ")}
          className="shrink-0 text-note-muted tabular-nums"
        >
          +{formatCount(hidden.length)}
        </span>
      )}
    </span>
  );
}
