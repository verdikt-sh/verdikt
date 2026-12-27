import { AutomationRow } from "~/features/sidebar/components/automation-row";
import { MoreRunsRow } from "~/features/sidebar/components/more-runs-row";
import { OccurrenceRow } from "~/features/sidebar/components/occurrence-row";
import type { AutomationTreeRow } from "~/features/sidebar/lib/automation-rows";

type AutomationsRowProps = {
  row: AutomationTreeRow;
  selected: boolean;
  menu: boolean;
};

export function AutomationsRow({ row, selected, menu }: AutomationsRowProps) {
  switch (row.kind) {
    case "automation":
      return <AutomationRow row={row} selected={selected} />;
    case "occurrence":
      return <OccurrenceRow row={row} selected={selected} menu={menu} />;
    case "more-runs":
      return <MoreRunsRow row={row} selected={selected} />;
  }
}
