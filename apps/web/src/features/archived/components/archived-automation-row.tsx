import { CalendarClock, ChevronDown } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Marked,
  RepoCell,
  RowGrid,
} from "~/features/archived/components/archived-row-cells";
import type { ArchivedRow } from "~/features/archived/lib/archived-rows";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { cn } from "~/lib/cn";
import { formatCounted } from "~/lib/format";

type AutomationRow = Extract<ArchivedRow, { kind: "automation" }>;

const RUN = { one: "run", other: "runs" };

export function ArchivedAutomationRow({
  row,
  onFold,
}: {
  row: AutomationRow;
  onFold: (automationId: string, folded: boolean) => void;
}) {
  const now = useNow();
  const { automation, open } = row;
  const runs = formatCounted(automation.runs, RUN);
  const fold = (folded: boolean) => {
    onFold(automation.automationId, folded);
  };
  return (
    <div role="listitem" className="@container h-full">
      <RowGrid>
        <Button
          type="button"
          variant="list-row-cover"
          size="inline"
          aria-expanded={open}
          className="min-w-0 shrink justify-start text-left"
          onClick={() => {
            fold(open);
          }}
          onKeyDown={(event) => {
            if (event.key === (open ? "ArrowLeft" : "ArrowRight")) {
              event.preventDefault();
              fold(open);
            }
          }}
        >
          <span className="flex min-w-0 items-center gap-2">
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform duration-100 motion-reduce:transition-none",
                !open && "-rotate-90",
              )}
            />
            <CalendarClock
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="min-w-0 truncate">
                <Marked text={automation.name} marks={row.nameMarks} />
              </span>{" "}
              <span className="hidden min-w-0 shrink-4 truncate font-mono text-note-muted @sm:inline">
                <Marked
                  text={`/${automation.flowName}`}
                  marks={row.contextMarks}
                />
              </span>
            </span>
          </span>
        </Button>
        <RepoCell name={automation.repoName} />
        <span className="hidden truncate text-note-muted tabular-nums @2xl:block">
          {runs}
        </span>
        <span
          title="Last archived run"
          className="text-right text-note-muted tabular-nums"
        >
          {formatAge(new Date(automation.lastRunAt), now)}
        </span>
        <span className="truncate text-right text-note-muted tabular-nums @2xl:invisible">
          {runs}
        </span>
      </RowGrid>
    </div>
  );
}
