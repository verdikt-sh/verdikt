import { ChevronLeft, ChevronRight } from "lucide-react";
import * as React from "react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/cn";
import {
  addDays,
  addMonths,
  calendarOf,
  type Day,
  fullDayText,
  monthText,
} from "~/lib/cost-dates";

type CalendarProps = {
  today: Day;
  first: Day | null;
  last: Day | null;
  min: Day | null;
  max: Day | null;
  anchor?: Day | null;
  onPick: (day: Day, extend: boolean) => void;
};

type CalendarDayProps = {
  day: Day;
  focusable: boolean;
  outside: boolean;
  enabled: boolean;
  isToday: boolean;
  isFirst: boolean;
  isLast: boolean;
  isInside: boolean;
  isPicked: boolean;
  onPick: (day: Day, extend: boolean) => void;
  onPoint: () => void;
  onMove: (event: React.KeyboardEvent) => void;
};

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const MOVES: Partial<Record<string, (day: Day) => Day>> = {
  ArrowLeft: (day) => addDays(day, -1),
  ArrowRight: (day) => addDays(day, 1),
  ArrowUp: (day) => addDays(day, -7),
  ArrowDown: (day) => addDays(day, 7),
  PageUp: (day) => addMonths(day, -1),
  PageDown: (day) => addMonths(day, 1),
};

function clamped(day: Day, min: Day | null, max: Day | null): Day {
  if (min !== null && day < min) {
    return min;
  }
  return max !== null && day > max ? max : day;
}

function monthOf(day: Day): string {
  return day.slice(0, 7);
}

function Calendar({
  today,
  first,
  last,
  min,
  max,
  anchor = null,
  onPick,
}: CalendarProps) {
  const start = clamped(last ?? today, min, max);
  const [seen, setSeen] = React.useState({ start, at: start });
  const [pointed, setPointed] = React.useState<Day | null>(null);
  const grid = React.useRef<HTMLDivElement>(null);
  const [shownFirst = null, shownLast = null] =
    anchor === null ? [first, last] : [anchor, pointed ?? anchor].toSorted();
  if (seen.start !== start) {
    setSeen({ start, at: start });
  }
  const { at } = seen;
  const { days, month } = calendarOf(at);
  const go = (day: Day) => {
    const next = clamped(day, min, max);
    setSeen({ start, at: next });
    return next;
  };

  const moveFocus = (event: React.KeyboardEvent) => {
    const move = MOVES[event.key];
    if (move === undefined) {
      return;
    }
    event.preventDefault();
    const next = go(move(at));
    requestAnimationFrame(() => {
      grid.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus();
    });
  };

  return (
    <div data-slot="calendar" className="flex w-60 flex-col gap-1">
      <div className="flex items-center justify-between pl-2">
        <span className="text-item-title" aria-live="polite">
          {monthText(month)}
        </span>
        <span className="flex">
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label="Previous month"
            disabled={min !== null && monthOf(min) >= monthOf(month)}
            onClick={() => {
              go(addMonths(at, -1));
            }}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label="Next month"
            disabled={max !== null && monthOf(max) <= monthOf(month)}
            onClick={() => {
              go(addMonths(at, 1));
            }}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </span>
      </div>
      <div
        aria-hidden="true"
        className="grid grid-cols-7 text-center text-detail-muted leading-6"
      >
        {WEEKDAYS.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div
        ref={grid}
        role="group"
        aria-label={monthText(month)}
        className="grid grid-cols-7 gap-y-0.5"
        onPointerLeave={() => {
          setPointed(null);
        }}
      >
        {days.map((day) => (
          <CalendarDay
            key={day}
            day={day}
            focusable={day === at}
            outside={monthOf(day) !== monthOf(month)}
            enabled={day === clamped(day, min, max)}
            isToday={day === today}
            isFirst={day === shownFirst}
            isLast={day === shownLast}
            isInside={
              shownFirst !== null &&
              shownLast !== null &&
              day >= shownFirst &&
              day <= shownLast
            }
            isPicked={
              anchor === null
                ? day === shownFirst || day === shownLast
                : day === anchor
            }
            onPick={(picked, extend) => {
              setPointed(null);
              onPick(picked, extend);
            }}
            onPoint={() => {
              if (anchor !== null) {
                setPointed(day);
              }
            }}
            onMove={moveFocus}
          />
        ))}
      </div>
    </div>
  );
}

function CalendarDay({
  day,
  focusable,
  outside,
  enabled,
  isToday,
  isFirst,
  isLast,
  isInside,
  isPicked,
  onPick,
  onPoint,
  onMove,
}: CalendarDayProps) {
  return (
    <button
      type="button"
      data-day={day}
      tabIndex={focusable ? 0 : -1}
      disabled={!enabled}
      aria-label={fullDayText(day)}
      aria-pressed={isInside}
      aria-current={isToday ? "date" : undefined}
      onClick={(event) => {
        onPick(day, event.shiftKey);
      }}
      onPointerEnter={onPoint}
      onFocus={onPoint}
      onKeyDown={onMove}
      className={cn(
        "relative h-7 cursor-pointer text-row tabular-nums outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:text-muted-foreground/40",
        !isInside && "rounded-md hover:bg-muted disabled:hover:bg-transparent",
        isInside && !isPicked && "bg-accent",
        isFirst && "rounded-l-md",
        isLast && "rounded-r-md",
        isPicked && "bg-primary text-primary-foreground disabled:bg-accent",
        outside && !isInside && "text-muted-foreground/60",
        isToday && !isPicked && "font-semibold text-brand",
      )}
    >
      {Number(day.slice(8))}
    </button>
  );
}

export { Calendar };
