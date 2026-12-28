import type {
  CostDimension,
  CostFilter,
  CostReport,
  CostReportInput,
} from "@repo/sdk";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { Button } from "~/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import {
  type VirtualTableRowProps,
  VirtualTableRows,
} from "~/components/virtual-columns";
import type { LabelNaming } from "~/features/insights/components/costs/cost-row-menu";
import {
  type CostColumns,
  CostTableRow,
  CostTotalRow,
} from "~/features/insights/components/costs/cost-table-row";
import type { OpenRows } from "~/features/insights/hooks/use-open-rows";
import { useRowReports } from "~/features/insights/hooks/use-row-reports";
import {
  type CostLine,
  type CostRowLine,
  linesOf,
  moveIn,
  pathId,
} from "~/features/insights/lib/cost-rows";
import {
  dimensionName,
  isOneInSession,
  labelDimensionOf,
} from "~/features/insights/lib/dimensions";
import {
  type CostColumn,
  type CostSort,
  firstDirection,
  sortOf,
} from "~/features/insights/lib/sort-rows";
import { cn } from "~/lib/cn";
import { focusedElement } from "~/lib/focused-element";
import { formatCount } from "~/lib/format";

type CostTableProps = {
  report: CostReport;
  input: CostReportInput;
  currentTitle: string;
  previousTitle: string | null;
  sort: CostSort | null;
  open: OpenRows;
  names: LabelNaming | null;
  scrollParent: HTMLElement;
  onOnly: (only: CostFilter) => void;
  onSort: (sort: CostSort) => void;
};

type CostTableHeadProps = {
  by: CostDimension;
  columns: CostColumns;
  sort: CostSort;
  currentTitle: string;
  previousTitle: string | null;
  onSort: (sort: CostSort) => void;
};

type SortHeadProps = {
  column: CostColumn;
  by: CostDimension;
  sort: CostSort;
  align?: "left" | "right";
  className?: string;
  onSort: (sort: CostSort) => void;
  children: ReactNode;
};

const ROW_HEIGHT = 37;

const TOP = "hidden @4xl:table-cell";

const ACTIVITY = "hidden w-32 @3xl:table-cell";

const PREVIOUS = "hidden w-28 @2xl:table-cell";

const SHARE = "hidden w-24 @md:table-cell";

const TOP_WIDTH = "w-52";

const TOP_WIDTH_BESIDE_ACTIVITY = "w-36";

const LONG_TITLE = 12;

const LONGEST_TITLE = 24;

const LONG_CURRENT = 18;

function lineId({ id }: CostLine): string {
  return id;
}

function columnsOf(
  { by, thenBy }: CostReportInput,
  previousTitle: string | null,
): CostColumns {
  return {
    top:
      by === "session" && thenBy !== null && isOneInSession(thenBy)
        ? null
        : thenBy,
    activity: by === "task" || by === "session",
    previous: previousTitle !== null,
  };
}

function focusRow(area: HTMLElement | null, id: string): void {
  const rows = area?.querySelectorAll<HTMLElement>("[data-path]") ?? [];
  [...rows]
    .find(({ dataset }) => dataset.path === id)
    ?.querySelector<HTMLElement>("[data-cost-row]")
    ?.focus();
}

export function CostTable({
  report,
  input,
  currentTitle,
  previousTitle,
  sort,
  open,
  names,
  scrollParent,
  onOnly,
  onSort,
}: CostTableProps) {
  const area = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [wanted, setWanted] = useState<{ id: string } | null>(null);
  const renamed = useRef<{ from: string; to: string } | null>(null);
  const answers = useRowReports(input, open.paths);
  const columns = columnsOf(input, previousTitle);
  const chosen = sort?.column === "top" && columns.top === null ? null : sort;
  const lines = linesOf({
    grouping: input,
    rows: report.rows,
    answers,
    sort: chosen,
    open: open.paths,
    whole: open.whole,
  });

  useEffect(() => {
    if (wanted !== null) {
      focusRow(area.current, wanted.id);
    }
  }, [wanted]);

  useEffect(() => {
    const change = renamed.current;
    if (
      change === null ||
      lines.some(({ id }) => id === change.from) ||
      !lines.some(({ id }) => id === change.to)
    ) {
      return;
    }
    renamed.current = null;
    if (focusedElement() === null) {
      setActive(change.to);
      setWanted({ id: change.to });
    }
  }, [lines]);

  const move = (id: string, event: KeyboardEvent<HTMLElement>) => {
    const next = moveIn(lines, { id, key: event.key });
    if (next === null) {
      return;
    }
    event.preventDefault();
    if ("toggle" in next) {
      open.toggle(next.toggle);
      return;
    }
    setActive(next.focus);
    setWanted({ id: next.focus });
  };
  const rowOf = (line: CostRowLine, place: VirtualTableRowProps) => (
    <CostTableRow
      line={line}
      place={place}
      input={input}
      total={report.total.usd ?? 0}
      columns={columns}
      names={names}
      onToggle={() => {
        open.toggle(line.path);
      }}
      onOnly={() => {
        onOnly(line.row.only);
      }}
      onRenamed={({ key, value }) => {
        renamed.current = {
          from: line.id,
          to: pathId([
            ...line.path.slice(0, -1),
            { by: labelDimensionOf(key), key: value?.toLowerCase() ?? "" },
          ]),
        };
      }}
      onFocus={() => {
        setActive(line.id);
      }}
      onMove={(event) => {
        move(line.id, event);
      }}
    />
  );

  return (
    <div ref={area} className="@container [overflow-anchor:none]">
      <Table className="table-fixed">
        <CostTableHead
          by={input.by}
          columns={columns}
          sort={sortOf(input.by, chosen)}
          currentTitle={currentTitle}
          previousTitle={previousTitle}
          onSort={onSort}
        />
        <TableBody>
          <VirtualTableRows
            rows={lines}
            rowKey={lineId}
            rowHeight={ROW_HEIGHT}
            keepMounted={active}
            scrollParent={scrollParent}
            renderRow={(line, place) =>
              line.kind === "row" ? (
                rowOf(line, place)
              ) : (
                <TableRow {...place}>
                  <TableCell className="overflow-visible">
                    <Button
                      variant="ghost-muted"
                      size="xs"
                      className="ml-3"
                      onClick={() => {
                        open.showWhole(line.id);
                      }}
                    >
                      Show {formatCount(line.left)} more
                    </Button>
                  </TableCell>
                </TableRow>
              )
            }
          />
          <CostTotalRow report={report} columns={columns} />
        </TableBody>
      </Table>
    </div>
  );
}

function CostTableHead({
  by,
  columns,
  sort,
  currentTitle,
  previousTitle,
  onSort,
}: CostTableHeadProps) {
  const head = { by, sort, onSort };
  return (
    <TableHeader>
      <TableRow>
        <SortHead {...head} column="name">
          {dimensionName(by)}
        </SortHead>
        {columns.top !== null && (
          <SortHead
            {...head}
            column="top"
            className={cn(
              TOP,
              columns.activity ? TOP_WIDTH_BESIDE_ACTIVITY : TOP_WIDTH,
            )}
          >
            Costliest {dimensionName(columns.top).toLowerCase()}
          </SortHead>
        )}
        {columns.activity && (
          <SortHead
            {...head}
            column="activity"
            align="right"
            className={ACTIVITY}
          >
            Last activity
          </SortHead>
        )}
        {previousTitle !== null && (
          <SortHead
            {...head}
            column="previous"
            align="right"
            className={cn(
              PREVIOUS,
              previousTitle.length > LONG_TITLE && "w-48",
              previousTitle.length > LONGEST_TITLE && "w-60",
            )}
          >
            {previousTitle}
          </SortHead>
        )}
        <SortHead
          {...head}
          column="amount"
          align="right"
          className={currentTitle.length > LONG_CURRENT ? "w-48" : "w-40"}
        >
          {currentTitle}
        </SortHead>
        <SortHead {...head} column="share" align="right" className={SHARE}>
          Share
        </SortHead>
      </TableRow>
    </TableHeader>
  );
}

function SortHead({
  column,
  by,
  sort,
  align = "left",
  className,
  onSort,
  children,
}: SortHeadProps) {
  const isSorted = sort.column === column;
  const Arrow = sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead
      aria-sort={
        isSorted ? (sort.dir === "asc" ? "ascending" : "descending") : "none"
      }
      className={cn(align === "right" && "text-right", className)}
    >
      <Button
        variant="ghost-muted"
        size="xs"
        className={cn(
          "group/sort max-w-full",
          align === "right" ? "-mr-2 flex-row-reverse" : "-ml-2",
          column === "name" && "ml-3",
        )}
        onClick={() => {
          const flipped = sort.dir === "asc" ? "desc" : "asc";
          onSort({
            column,
            dir: isSorted ? flipped : firstDirection(column, by),
          });
        }}
      >
        <span className={cn("truncate", isSorted && "text-foreground")}>
          {children}
        </span>
        <Arrow
          aria-hidden="true"
          className={
            isSorted
              ? "text-foreground"
              : "opacity-0 group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50"
          }
        />
      </Button>
    </TableHead>
  );
}
