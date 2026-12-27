import type {
  Amount,
  CostDimension,
  CostReport,
  CostReportInput,
  CostRow,
} from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import type { KeyboardEvent } from "react";

import { useReadCostReport } from "~/api/cost.queries";
import { CostAmount } from "~/components/cost-amount";
import { TableCell, TableRow } from "~/components/ui/table";
import type { VirtualTableRowProps } from "~/components/virtual-columns";
import {
  CostRowMenu,
  type LabelNaming,
} from "~/features/insights/components/costs/cost-row-menu";
import { CostRowName } from "~/features/insights/components/costs/cost-row-name";
import {
  type CostRowLine,
  inputUnder,
} from "~/features/insights/lib/cost-rows";
import { isCodeName } from "~/features/insights/lib/dimensions";
import { cn } from "~/lib/cn";
import { formatShare, NO_AMOUNT } from "~/lib/cost-format";
import { formatDayTime } from "~/lib/date-format";

export type CostColumns = {
  top: CostDimension | null;
  activity: boolean;
  previous: boolean;
};

type CostTableRowProps = {
  line: CostRowLine;
  place: VirtualTableRowProps;
  input: CostReportInput;
  total: number;
  columns: CostColumns;
  names: LabelNaming | null;
  onToggle: () => void;
  onOnly: () => void;
  onRenamed: (to: Label) => void;
  onFocus: () => void;
  onMove: (event: KeyboardEvent<HTMLElement>) => void;
};

const TOP = "hidden @4xl:table-cell";

const ACTIVITY = "hidden @3xl:table-cell";

const PREVIOUS = "hidden @2xl:table-cell";

const SHARE = "hidden @md:table-cell";

export function CostTableRow({
  line,
  place,
  input,
  total,
  columns,
  names,
  onToggle,
  onOnly,
  onRenamed,
  onFocus,
  onMove,
}: CostTableRowProps) {
  const read = useReadCostReport();
  const { row, open } = line;
  const { amount, previous, top, lastActivityAt } = row;
  const isTop = line.path.length === 1;
  return (
    <CostRowMenu
      line={line}
      names={names}
      onOnly={onOnly}
      onRenamed={onRenamed}
    >
      <TableRow
        {...place}
        data-path={line.id}
        className="group/row relative"
        onPointerEnter={() => {
          const under = open === false ? inputUnder(input, line.path) : null;
          if (under !== null) {
            read(under);
          }
        }}
      >
        <TableCell>
          <CostRowName
            line={line}
            covers={
              isTop || columns.top === null
                ? "nothing"
                : columns.activity
                  ? "narrow"
                  : "wide"
            }
            onToggle={onToggle}
            onOnly={onOnly}
            onFocus={onFocus}
            onMove={onMove}
          />
        </TableCell>
        {columns.top !== null && (
          <TableCell className={TOP}>
            {isTop && top !== null && <Costliest top={top} by={columns.top} />}
          </TableCell>
        )}
        {columns.activity && (
          <TableCell className={cn("text-right", ACTIVITY)}>
            {isTop && lastActivityAt !== null && (
              <span className="text-muted-foreground">
                {formatDayTime(Date.parse(lastActivityAt))}
              </span>
            )}
          </TableCell>
        )}
        {columns.previous && (
          <TableCell className={cn("text-right", PREVIOUS)}>
            <PreviousAmount amount={previous} />
          </TableCell>
        )}
        <TableCell className="text-right">
          <span className={isTop ? "font-medium" : undefined}>
            {amount.usd === 0 ? <NoAmount /> : <CostAmount amount={amount} />}
          </span>
        </TableCell>
        <TableCell className={cn("text-right", SHARE)}>
          <Share usd={amount.usd} total={total} />
        </TableCell>
      </TableRow>
    </CostRowMenu>
  );
}

export function CostTotalRow({
  report,
  columns,
}: {
  report: Pick<CostReport, "total" | "previous">;
  columns: CostColumns;
}) {
  return (
    <TableRow>
      <TableCell>
        <span className="ml-5 font-medium">Total</span>
      </TableCell>
      {columns.top !== null && <TableCell className={TOP} />}
      {columns.activity && <TableCell className={ACTIVITY} />}
      {columns.previous && (
        <TableCell className={cn("text-right", PREVIOUS)}>
          <PreviousAmount amount={report.previous} />
        </TableCell>
      )}
      <TableCell className="text-right">
        <span className="font-medium">
          <CostAmount amount={report.total} />
        </span>
      </TableCell>
      <TableCell className={SHARE} />
    </TableRow>
  );
}

function Costliest({
  top,
  by,
}: {
  top: NonNullable<CostRow["top"]>;
  by: CostDimension;
}) {
  return (
    <span className="flex items-baseline gap-2">
      <span
        title={top.name}
        className={cn("truncate", isCodeName(by) && "font-mono text-row")}
      >
        {top.name}
      </span>
      <CostAmount amount={{ usd: top.usd, notKnown: [] }} tone="muted" />
    </span>
  );
}

function Share({ usd, total }: { usd: number | null; total: number }) {
  return usd === null || usd === 0 ? null : (
    <span className="text-muted-foreground tabular-nums">
      {formatShare(usd, total)}
    </span>
  );
}

function PreviousAmount({ amount }: { amount: Amount | null }) {
  return amount === null || amount.usd === 0 ? (
    <NoAmount />
  ) : (
    <CostAmount amount={amount} tone="muted" />
  );
}

function NoAmount() {
  return <span className="text-muted-foreground">{NO_AMOUNT}</span>;
}
