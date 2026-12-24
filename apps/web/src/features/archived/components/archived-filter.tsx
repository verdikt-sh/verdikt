import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import type { ArchivedFilter as Filter } from "~/lib/archived-search";

const FILTERS: readonly { show: Filter; label: string }[] = [
  { show: "all", label: "All" },
  { show: "tasks", label: "Tasks" },
  { show: "runs", label: "Flow runs" },
  { show: "conversations", label: "Flow conversations" },
  { show: "sessions", label: "Sessions" },
];

type ArchivedFilterProps = { show: Filter; onShow: (show: Filter) => void };

export function ArchivedFilter({ show, onShow }: ArchivedFilterProps) {
  return (
    <div className="flex shrink-0 px-4 pt-3">
      <SegmentedControl size="label" aria-label="Show">
        {FILTERS.map((each) => (
          <SegmentedControlItem
            key={each.show}
            type="button"
            size="label"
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
