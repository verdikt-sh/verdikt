import type { CostReport } from "@repo/sdk";
import { type KeyboardEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import {
  type BarSize,
  barDate,
  barPeriod,
  barText,
  type CostPeriod,
  type Day,
  everyBar,
} from "~/lib/cost-dates";
import { formatUsd } from "~/lib/cost-format";

type CostBarsProps = {
  report: Pick<CostReport, "bars" | "barSize">;
  to: string;
  today: Day;
  onChoose: (period: CostPeriod) => void;
};

type CostBarProps = {
  text: string;
  usd: number;
  most: number;
  focusable: boolean;
  onFocus: () => void;
  onChoose: (() => void) | null;
};

const LEAST_HEIGHT = 3;

const DATES_SHOWN = 6;

const MOVES: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 };

const SIZE_NAMES: Record<BarSize, string> = {
  hour: "hour",
  day: "day",
  week: "week",
  month: "month",
};

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const move = MOVES[event.key];
  if (move === undefined) {
    return;
  }
  event.preventDefault();
  const bars = [
    ...(event.currentTarget.closest("ul")?.querySelectorAll("button") ?? []),
  ];
  const at = bars.findIndex((bar) => bar === event.currentTarget);
  bars[at + move]?.focus();
}

export function CostBars({
  report: { bars, barSize },
  to,
  today,
  onChoose,
}: CostBarsProps) {
  const every = everyBar(bars, { size: barSize, to });
  const [focused, setFocused] = useState<string | null>(null);
  const most = Math.max(0, ...every.map(({ usd }) => usd));
  if (every.length < 2) {
    return null;
  }
  const reached = every.findLast(({ usd }) => usd > 0)?.at;
  const stop = every.some(({ at }) => at === focused) ? focused : reached;
  const stride = Math.max(1, Math.ceil(every.length / DATES_SHOWN));
  return (
    <div>
      <ul
        aria-label={`Cost by ${SIZE_NAMES[barSize]}`}
        className="flex h-16 border-b"
      >
        {every.map(({ at, usd }) => {
          const period = barPeriod(at, barSize);
          return (
            <li key={at} className="flex min-w-0 flex-1">
              <CostBar
                text={barText(at, { size: barSize, today })}
                usd={usd}
                most={most}
                focusable={at === stop}
                onFocus={() => {
                  setFocused(at);
                }}
                onChoose={
                  period === null
                    ? null
                    : () => {
                        onChoose(period);
                      }
                }
              />
            </li>
          );
        })}
      </ul>
      <div aria-hidden="true" className="mt-1.5 flex h-4">
        {every.map(({ at }, index) => (
          <span key={at} className="relative min-w-0 flex-1">
            {index % stride === 0 && index + 1 < every.length && (
              <span className="absolute left-0 text-detail-muted whitespace-nowrap">
                {barDate(at, { size: barSize, today })}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

function CostBar({
  text,
  usd,
  most,
  focusable,
  onFocus,
  onChoose,
}: CostBarProps) {
  const label = `${text}: ${formatUsd(usd)}`;
  const height = Math.max(LEAST_HEIGHT, (usd / most) * 100);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="chart-bar"
          size="chart-bar"
          className="min-w-0 flex-1 items-end"
          aria-label={label}
          aria-disabled={onChoose === null || usd === 0}
          tabIndex={focusable ? 0 : -1}
          onFocus={onFocus}
          onClick={() => {
            if (usd > 0) {
              onChoose?.();
            }
          }}
          onKeyDown={moveFocus}
        >
          <svg
            aria-hidden="true"
            className="size-full fill-primary/75 group-hover/bar:fill-primary"
          >
            {usd > 0 && (
              <rect
                y={`${String(100 - height)}%`}
                width="100%"
                height={`${String(height)}%`}
                rx="2"
              />
            )}
          </svg>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
