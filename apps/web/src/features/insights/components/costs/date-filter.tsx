import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { type KeyboardEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { Calendar } from "~/components/ui/calendar";
import { Input } from "~/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import {
  choiceOf,
  choiceText,
  COST_DATE_PRESETS,
  type CostDateChoice,
  type CostPeriod,
  type Day,
  movedPeriod,
  periodOf,
  presetText,
  shownDay,
  typedDay,
} from "~/lib/cost-dates";

type DateFilterProps = {
  choice: CostDateChoice;
  today: Day;
  countedSince: Day | null;
  onChoose: (choice: CostDateChoice) => void;
};

type DayFieldProps = {
  label: string;
  day: Day | null;
  today: Day;
  placeholder: string;
  onType: (day: Day) => void;
};

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
    return;
  }
  event.preventDefault();
  const group = event.currentTarget.parentElement;
  const choices = [...(group?.querySelectorAll("button") ?? [])];
  const at = choices.findIndex((choice) => choice === event.currentTarget);
  const next = at + (event.key === "ArrowDown" ? 1 : -1);
  choices.at(next % choices.length)?.focus();
}

export function DateFilter({
  choice,
  today,
  countedSince,
  onChoose,
}: DateFilterProps) {
  const [open, setOpen] = useState(false);
  const period = periodOf(choice, today);
  const before = movedPeriod(period, -1);
  const after = movedPeriod(period, 1);
  const go = (next: CostPeriod | null) => {
    if (next !== null) {
      onChoose(choiceOf(next, today));
    }
  };
  return (
    <div role="group" aria-label="Date" className="flex items-center gap-0.5">
      <Button
        variant="ghost-muted"
        size="icon-sm"
        aria-label="Period before"
        disabled={
          before === null || countedSince === null || before.last < countedSince
        }
        onClick={() => {
          go(before);
        }}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm">
            <span className="text-muted-foreground">Date</span>
            {choiceText(choice, today)}
            <ChevronDown
              aria-hidden="true"
              className="text-muted-foreground"
              data-icon="inline-end"
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" size="dates">
          <div
            role="group"
            aria-label="Periods"
            className="flex w-36 flex-col gap-px border-r p-1.5"
          >
            {COST_DATE_PRESETS.map((preset) => (
              <Button
                key={preset}
                variant="ghost-toggle"
                size="nav-row"
                aria-pressed={choice.date === preset}
                onKeyDown={moveFocus}
                onClick={() => {
                  onChoose({ date: preset });
                  setOpen(false);
                }}
              >
                {presetText(preset)}
              </Button>
            ))}
          </div>
          <DateRange
            period={period}
            today={today}
            countedSince={countedSince}
            onChoose={go}
            onPicked={() => {
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <Button
        variant="ghost-muted"
        size="icon-sm"
        aria-label="Period after"
        disabled={after === null || (after.first ?? "") > today}
        onClick={() => {
          go(after);
        }}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </div>
  );
}

function DateRange({
  period: { first, last },
  today,
  countedSince,
  onChoose,
  onPicked,
}: {
  period: CostPeriod;
  today: Day;
  countedSince: Day | null;
  onChoose: (period: CostPeriod) => void;
  onPicked: () => void;
}) {
  const [start, setStart] = useState<Day | null>(null);
  const from = start ?? first ?? countedSince;
  const to = start === null ? last : null;
  const choose = (one: Day, other: Day) => {
    onChoose(
      one <= other ? { first: one, last: other } : { first: other, last: one },
    );
  };
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex w-60 items-center gap-1.5">
        <DayField
          key={`first ${from ?? ""}`}
          label="From"
          placeholder="Start date"
          day={from}
          today={today}
          onType={(day) => {
            setStart(null);
            choose(day, last);
          }}
        />
        <span className="text-item-detail-muted">to</span>
        <DayField
          key={`last ${to ?? ""}`}
          label="To"
          placeholder="End date"
          day={to}
          today={today}
          onType={(day) => {
            setStart(null);
            choose(start ?? first ?? day, day);
          }}
        />
      </div>
      <Calendar
        today={today}
        first={from}
        last={start ?? last}
        min={countedSince}
        max={today}
        anchor={start}
        onPick={(day, extend) => {
          const picked = start ?? (extend ? first : null);
          if (picked === null) {
            setStart(day);
            return;
          }
          setStart(null);
          choose(picked, day);
          onPicked();
        }}
      />
    </div>
  );
}

function DayField({ label, day, today, placeholder, onType }: DayFieldProps) {
  const shown = day === null ? "" : shownDay(day);
  const [text, setText] = useState(shown);
  const [refused, setRefused] = useState(false);
  const apply = () => {
    if (text === shown) {
      return;
    }
    const typed = typedDay(text, today);
    setRefused(typed === null);
    if (typed !== null) {
      setText(shownDay(typed));
      onType(typed);
    }
  };
  return (
    <Input
      aria-label={label}
      aria-invalid={refused}
      placeholder={placeholder}
      spellCheck={false}
      autoComplete="off"
      className="h-7 flex-1"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        setRefused(false);
      }}
      onBlur={apply}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          apply();
        }
      }}
    />
  );
}
