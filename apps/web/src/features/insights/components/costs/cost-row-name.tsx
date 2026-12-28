import { ArrowUpRight, ChevronRight } from "lucide-react";
import type { ComponentProps, KeyboardEvent } from "react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { CostTargetLink } from "~/features/insights/components/costs/cost-target-link";
import type { CostRowLine } from "~/features/insights/lib/cost-rows";
import { isCodeName } from "~/features/insights/lib/dimensions";
import { cn } from "~/lib/cn";
import { formatDayTime } from "~/lib/date-format";

type CostRowNameProps = {
  line: CostRowLine;
  covers: "nothing" | "narrow" | "wide";
  onToggle: () => void;
  onOnly: () => void;
  onFocus: () => void;
  onMove: (event: KeyboardEvent<HTMLElement>) => void;
};

const CODE = "font-mono text-row";

const OVER_THE_TOP_COLUMN = {
  nothing: "",
  narrow: "@4xl:w-[calc(100%+9rem)]",
  wide: "@4xl:w-[calc(100%+13rem)]",
};

const INDENTS = ["pl-0", "pl-5", "pl-10", "pl-15"];

export function CostRowName({
  line,
  covers,
  onToggle,
  onOnly,
  onFocus,
  onMove,
}: CostRowNameProps) {
  const { path, place, open } = line;
  const button: ComponentProps<typeof Button> = {
    variant: "table-row",
    size: "inline",
    className: "min-w-0 shrink justify-start",
  };
  const name = <Name line={line} />;
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1.5",
        INDENTS[path.length - 1],
        OVER_THE_TOP_COLUMN[covers],
      )}
    >
      <Unfold line={line} onToggle={onToggle} />
      {place === null ? (
        <Button
          {...button}
          data-cost-row
          aria-expanded={open ?? undefined}
          onClick={open === null ? onOnly : onToggle}
          onFocus={onFocus}
          onKeyDown={onMove}
        >
          {name}
        </Button>
      ) : (
        <Button {...button} asChild>
          <CostTargetLink
            place={place}
            data-cost-row
            onFocus={onFocus}
            onKeyDown={onMove}
          >
            {name}
          </CostTargetLink>
        </Button>
      )}
      <div className="@container/beside pointer-events-none flex min-w-5 flex-1 items-center gap-1.5">
        <Detail line={line} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="table-row-action"
              size="dot"
              className="pointer-events-auto"
              aria-label={`Show only ${line.row.name}`}
              onClick={onOnly}
            >
              <ArrowUpRight aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Show only this</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

function Unfold({
  line: { row, open, place },
  onToggle,
}: Pick<CostRowNameProps, "line" | "onToggle">) {
  const chevron = (
    <ChevronRight
      aria-hidden="true"
      className={cn(
        "size-3.5 shrink-0 text-muted-foreground transition-transform duration-100",
        open === true && "rotate-90",
        open === null && "invisible",
      )}
    />
  );
  return place === null || open === null ? (
    chevron
  ) : (
    <Button
      variant="ghost-muted"
      size="dot"
      className="relative z-10 -m-1"
      tabIndex={-1}
      aria-expanded={open}
      aria-label={`Details of ${row.name}`}
      onClick={onToggle}
    >
      {chevron}
    </Button>
  );
}

function Name({
  line: {
    by,
    row: { key, name, target },
  },
}: Pick<CostRowNameProps, "line">) {
  const isStep = by === "work" && target !== null && target.seq !== null;
  return (
    <span
      title={name}
      className={cn(
        "truncate",
        key === null
          ? "text-muted-foreground"
          : (isCodeName(by) || isStep) && CODE,
      )}
    >
      {name}
    </span>
  );
}

function detailOf({ by, row }: CostRowLine): string {
  const { name, detail, startedAt } = row;
  return [
    detail === name ? null : detail,
    by === "work" && startedAt !== null
      ? formatDayTime(Date.parse(startedAt))
      : null,
  ]
    .filter((text) => text !== null && text !== "")
    .join(" · ");
}

function Detail({ line }: Pick<CostRowNameProps, "line">) {
  const detail = detailOf(line);
  return detail === "" ? null : (
    <span
      title={detail}
      className="hidden min-w-0 truncate text-item-detail-muted @min-[3.5rem]/beside:block"
    >
      {detail}
    </span>
  );
}
