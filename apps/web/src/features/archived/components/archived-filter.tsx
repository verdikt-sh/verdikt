import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import type { ArchivedFilter as Filter } from "~/lib/archived-search";

const FILTERS: readonly { show: Filter; label: string }[] = [
  { show: "all", label: "All" },
  { show: "tasks", label: "Tasks" },
  { show: "automations", label: "Automations" },
  { show: "runs", label: "Flow runs" },
  { show: "conversations", label: "Flow conversations" },
  { show: "sessions", label: "Sessions" },
];

type ArchivedFilterProps = { show: Filter; onShow: (show: Filter) => void };

export function ArchivedFilter({ show, onShow }: ArchivedFilterProps) {
  return (
    <div className="-mb-0.5 flex shrink-0 overflow-x-auto px-4 pt-3 pb-0.5">
      <SegmentedControl size="label" aria-label="Show">
        {FILTERS.map((each) => (
          <SegmentedControlItem
            key={each.show}
            type="button"
            size="label"
            className="shrink-0 whitespace-nowrap"
            aria-current={each.show === show ? "page" : undefined}
            onClick={() => {
              onShow(each.show);
            }}
          >
            {each.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}
