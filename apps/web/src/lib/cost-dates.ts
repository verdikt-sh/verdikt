import type { CostRange, CostReport } from "@repo/sdk";

export const COST_DATE_PRESETS = [
  "today",
  "yesterday",
  "7d",
  "30d",
  "this-month",
  "last-month",
  "this-year",
  "all",
] as const;

type CostDatePreset = (typeof COST_DATE_PRESETS)[number];

type CostDate = CostDatePreset | "custom";

export type Day = string;

export type CostPeriod = { first: Day | null; last: Day };

export type CostDateChoice = {
  date: CostDate;
  from?: Day | undefined;
  to?: Day | undefined;
};

export type BarSize = CostReport["barSize"];

type Calendar = { days: Day[]; month: Day };

type Counted = { countedSince: Day | null; today: Day };

type Bar = { size: BarSize; today: Day };

type Shape = "year" | "month" | "days";

const DAY_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/u;

const WEEK_DAYS = 7;

const CALENDAR_DAYS = 6 * WEEK_DAYS;

const PRESET_NAMES: Record<CostDatePreset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "this-month": "This month",
  "last-month": "Last month",
  "this-year": "This year",
  all: "All time",
};

const MONTH = new Intl.DateTimeFormat("en", { month: "long" });

const MONTH_AND_YEAR = new Intl.DateTimeFormat("en", {
  month: "long",
  year: "numeric",
});

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

const DAY_AND_YEAR = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const HOUR = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

const WEEKDAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function dayOf(at: Date): Day {
  const year = String(at.getFullYear()).padStart(4, "0");
  const month = String(at.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}-${String(at.getDate()).padStart(2, "0")}`;
}

export function dateOf(day: Day): Date {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

export function isDay(text: string): boolean {
  return DAY_TEXT.test(text) && dayOf(dateOf(text)) === text;
}

export function addDays(day: Day, count: number): Day {
  const at = dateOf(day);
  at.setDate(at.getDate() + count);
  return dayOf(at);
}

export function addMonths(day: Day, count: number): Day {
  const at = dateOf(day);
  const wanted = at.getDate();
  at.setDate(1);
  at.setMonth(at.getMonth() + count);
  const longest = dateOf(dayOf(at));
  longest.setMonth(longest.getMonth() + 1, 0);
  at.setDate(Math.min(wanted, longest.getDate()));
  return dayOf(at);
}

function firstOfMonth(day: Day): Day {
  return `${day.slice(0, 8)}01`;
}

function lastOfMonth(day: Day): Day {
  return addDays(addMonths(firstOfMonth(day), 1), -1);
}

function firstOfWeek(day: Day): Day {
  return addDays(day, -((dateOf(day).getDay() + 6) % WEEK_DAYS));
}

function daysBetween(first: Day, last: Day): number {
  const from = Date.parse(`${first}T00:00:00Z`);
  const to = Date.parse(`${last}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

function yearOf(day: Day): CostPeriod {
  const year = day.slice(0, 4);
  return { first: `${year}-01-01`, last: `${year}-12-31` };
}

function monthOf(day: Day): CostPeriod {
  return { first: firstOfMonth(day), last: lastOfMonth(day) };
}

function presetPeriod(preset: CostDatePreset, today: Day): CostPeriod {
  switch (preset) {
    case "today":
      return { first: today, last: today };
    case "yesterday": {
      const yesterday = addDays(today, -1);
      return { first: yesterday, last: yesterday };
    }
    case "7d":
      return { first: addDays(today, -6), last: today };
    case "30d":
      return { first: addDays(today, -29), last: today };
    case "this-month":
      return monthOf(today);
    case "last-month":
      return monthOf(addMonths(firstOfMonth(today), -1));
    case "this-year":
      return yearOf(today);
    case "all":
      return { first: null, last: today };
  }
}

export function periodOf(choice: CostDateChoice, today: Day): CostPeriod {
  if (choice.date !== "custom") {
    return presetPeriod(choice.date, today);
  }
  const from = choice.from ?? choice.to ?? today;
  const to = choice.to ?? choice.from ?? today;
  return from <= to ? { first: from, last: to } : { first: to, last: from };
}

export function choiceOf(period: CostPeriod, today: Day): CostDateChoice {
  const preset = COST_DATE_PRESETS.find((known) => {
    const { first, last } = presetPeriod(known, today);
    return first === period.first && last === period.last;
  });
  return preset === undefined
    ? { date: "custom", from: period.first ?? period.last, to: period.last }
    : { date: preset };
}

function shapeOf({ first, last }: CostPeriod): Shape {
  if (first === null) {
    return "days";
  }
  const year = yearOf(first);
  if (year.first === first && year.last === last) {
    return "year";
  }
  return firstOfMonth(first) === first && lastOfMonth(first) === last
    ? "month"
    : "days";
}

export function movedPeriod(
  period: CostPeriod,
  way: 1 | -1,
): CostPeriod | null {
  const { first, last } = period;
  if (first === null) {
    return null;
  }
  const shape = shapeOf(period);
  if (shape === "year") {
    return yearOf(addMonths(first, way * 12));
  }
  if (shape === "month") {
    return monthOf(addMonths(first, way));
  }
  const length = daysBetween(first, last) + 1;
  return {
    first: addDays(first, way * length),
    last: addDays(last, way * length),
  };
}

export function rangeOf({ first, last }: CostPeriod): CostRange {
  return {
    from: first === null ? null : dateOf(first).toISOString(),
    to: dateOf(addDays(last, 1)).toISOString(),
  };
}

function dayText(day: Day, today: Day): string {
  const format = day.slice(0, 4) === today.slice(0, 4) ? DAY : DAY_AND_YEAR;
  return format.format(dateOf(day));
}

export function periodText(period: CostPeriod, today: Day): string {
  const { first, last } = period;
  if (first === null) {
    return PRESET_NAMES.all;
  }
  const shape = shapeOf(period);
  if (shape === "year") {
    return first.slice(0, 4);
  }
  if (shape === "month") {
    const month = first.slice(0, 4) === today.slice(0, 4);
    return (month ? MONTH : MONTH_AND_YEAR).format(dateOf(first));
  }
  return first === last
    ? dayText(first, today)
    : `${dayText(first, today)} to ${dayText(last, today)}`;
}

export function presetText(preset: CostDatePreset): string {
  return PRESET_NAMES[preset];
}

export function choiceText(choice: CostDateChoice, today: Day): string {
  return choice.date === "custom"
    ? periodText(periodOf(choice, today), today)
    : PRESET_NAMES[choice.date];
}

function isPartial({ first, last }: CostPeriod, countedSince: Day | null) {
  return (
    countedSince !== null &&
    first !== null &&
    first < countedSince &&
    countedSince <= last
  );
}

function fromText(
  text: string,
  { period, countedSince, today }: Counted & { period: CostPeriod },
): string {
  return countedSince !== null && isPartial(period, countedSince)
    ? `${text}, from ${dayText(countedSince, today)}`
    : text;
}

export function currentTitle(
  choice: CostDateChoice,
  { countedSince, today }: Counted,
): string {
  const period = periodOf(choice, today);
  const isRolling = choice.date !== "custom" && !choice.date.endsWith("-month");
  const name =
    isRolling && choice.date !== "this-year"
      ? choiceText(choice, today)
      : periodText(period, today);
  const isOpen = shapeOf(period) !== "days" && today < period.last;
  return fromText(
    isOpen && !isPartial(period, countedSince) ? `${name} so far` : name,
    { period, countedSince, today },
  );
}

export function previousTitle(
  choice: CostDateChoice,
  { countedSince, today }: Counted,
): string | null {
  const previous = movedPeriod(periodOf(choice, today), -1);
  if (previous === null) {
    return null;
  }
  const names: Partial<Record<CostDate, string>> = {
    today: "Yesterday",
    "7d": "Previous 7 days",
    "30d": "Previous 30 days",
  };
  return fromText(names[choice.date] ?? periodText(previous, today), {
    period: previous,
    countedSince,
    today,
  });
}

export function barPeriod(at: string, size: BarSize): CostPeriod | null {
  const day = dayOf(new Date(at));
  switch (size) {
    case "hour":
      return null;
    case "day":
      return { first: day, last: day };
    case "week": {
      const first = firstOfWeek(day);
      return { first, last: addDays(first, WEEK_DAYS - 1) };
    }
    case "month":
      return monthOf(day);
  }
}

export function barDate(at: string, { size, today }: Bar): string {
  const time = new Date(at);
  switch (size) {
    case "hour":
      return HOUR.format(time);
    case "day":
    case "week":
      return dayText(dayOf(time), today);
    case "month":
      return MONTH_AND_YEAR.format(time);
  }
}

export function barText(at: string, { size, today }: Bar): string {
  const date = barDate(at, { size, today });
  return size === "week" ? `Week of ${date}` : date;
}

function nextBar(at: Date, size: BarSize): Date {
  if (size === "hour") {
    return new Date(at.getTime() + 3_600_000);
  }
  const day = dayOf(at);
  if (size === "month") {
    return dateOf(addMonths(day, 1));
  }
  return dateOf(addDays(day, size === "week" ? WEEK_DAYS : 1));
}

export function everyBar(
  bars: CostReport["bars"],
  { size, to }: { size: BarSize; to: string },
): CostReport["bars"] {
  const last = bars.at(-1);
  if (last === undefined) {
    return [];
  }
  const every = [...bars];
  const end = Date.parse(to);
  for (
    let at = nextBar(new Date(last.at), size);
    at.getTime() < end;
    at = nextBar(at, size)
  ) {
    every.push({ at: at.toISOString(), usd: 0 });
  }
  return every;
}

export function calendarOf(month: Day): Calendar {
  const first = firstOfWeek(firstOfMonth(month));
  return {
    month: firstOfMonth(month),
    days: Array.from({ length: CALENDAR_DAYS }, (_, index) =>
      addDays(first, index),
    ),
  };
}

export function monthText(day: Day): string {
  return MONTH_AND_YEAR.format(dateOf(day));
}

export function fullDayText(day: Day): string {
  return WEEKDAY.format(dateOf(day));
}

export function typedDay(text: string, today: Day): Day | null {
  const typed = text.trim();
  if (isDay(typed)) {
    return typed;
  }
  const parts =
    /^(\d{1,2})[\s/.-]+([a-z]{3,9}|\d{1,2})(?:[\s/.-]+(\d{4}))?$/iu.exec(typed);
  if (parts === null) {
    return null;
  }
  const [, date = "", name = "", year = today.slice(0, 4)] = parts;
  const month = Number.isNaN(Number(name))
    ? Array.from({ length: 12 }, (_, index) =>
        MONTH.format(new Date(2026, index, 1)).toLowerCase(),
      ).findIndex((known) => known.startsWith(name.toLowerCase())) + 1
    : Number(name);
  const day = `${year}-${String(month).padStart(2, "0")}-${date.padStart(2, "0")}`;
  return isDay(day) ? day : null;
}

export function shownDay(day: Day): string {
  return DAY_AND_YEAR.format(dateOf(day));
}
