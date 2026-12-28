import { sameLabel } from "@repo/sdk/label";

import { useUsedLabels } from "~/api/label.queries";
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "~/components/ui/dropdown-menu";
import type { Space } from "~/lib/in-space";

type ValuedLabel = { key: string; value: string };

const VALUES_SHOWN = 6;

function useValuesOf({ key, value }: ValuedLabel, space: Space): string[] {
  const used = useUsedLabels(space) ?? [];
  const others = used.flatMap(({ label }) =>
    label.key === key &&
    label.value !== null &&
    !sameLabel(label, { key, value })
      ? [label.value]
      : [],
  );
  return [value, ...others.slice(0, VALUES_SHOWN - 1)].toSorted((one, other) =>
    one.localeCompare(other, "en"),
  );
}

export function LabelValues({
  label,
  space,
  onChoose,
  onOther,
}: {
  label: ValuedLabel;
  space: Space;
  onChoose: (value: string) => void;
  onOther: () => void;
}) {
  const values = useValuesOf(label, space);
  return (
    <>
      <DropdownMenuRadioGroup value={label.value} onValueChange={onChoose}>
        {values.map((value) => (
          <DropdownMenuRadioItem key={value} value={value}>
            <span className="truncate">{value}</span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuItem onSelect={onOther}>
        <span className="text-muted-foreground">Another value…</span>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}
