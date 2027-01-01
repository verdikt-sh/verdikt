export type Noun = { one: string; other: string };

const COUNT = new Intl.NumberFormat("en");

const PLURAL = new Intl.PluralRules("en");

const COMPACT = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

const DURATION = {
  style: "unit",
  unitDisplay: "narrow",
  maximumFractionDigits: 0,
} as const;

const DURATION_SECONDS = new Intl.NumberFormat("en", {
  ...DURATION,
  unit: "second",
});
const DURATION_MINUTES = new Intl.NumberFormat("en", {
  ...DURATION,
  unit: "minute",
});
const DURATION_HOURS = new Intl.NumberFormat("en", {
  ...DURATION,
  unit: "hour",
});

const SECONDS = new Intl.NumberFormat("en", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const CHANGE = new Intl.NumberFormat("en", { signDisplay: "always" });

const PERCENT = new Intl.NumberFormat("en", {
  style: "percent",
  maximumFractionDigits: 0,
});

const KIB = 1024;

const BYTES = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "byte",
  unitDisplay: "long",
});

const AVERAGE = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

const SCORE = new Intl.NumberFormat("en", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const PERCENT_CHANGE = new Intl.NumberFormat("en", {
  style: "percent",
  maximumFractionDigits: 0,
  signDisplay: "exceptZero",
});

const KILOBYTES = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "kilobyte",
  maximumFractionDigits: 0,
});

const MEGABYTES = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "megabyte",
  maximumFractionDigits: 0,
});

const FEW_MEGABYTES = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "megabyte",
  maximumFractionDigits: 1,
});

const GIGABYTES = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "gigabyte",
  maximumFractionDigits: 1,
});

const KILOBYTE = 1_000;

const MEGABYTE = 1_000_000;

const GIGABYTE = 1_000_000_000;

const LARGEST_KILOBYTES = 999 * KILOBYTE;

const SMALLEST_WHOLE_MEGABYTES = 9_950_000;

const SMALLEST_GIGABYTES = GIGABYTE - MEGABYTE / 2;

function fileUnit(unit: string): Intl.NumberFormat {
  return new Intl.NumberFormat("en", {
    style: "unit",
    unit,
    maximumFractionDigits: 1,
  });
}

const FILE_KILOBYTES = fileUnit("kilobyte");

const FILE_LARGER_UNITS = [fileUnit("megabyte"), fileUnit("gigabyte")];

function withTypographicMinus(
  format: Intl.NumberFormat,
  value: number,
): string {
  return format
    .formatToParts(value)
    .map((part) => (part.type === "minusSign" ? "\u2212" : part.value))
    .join("");
}

export function formatAverage(value: number): string {
  return AVERAGE.format(value);
}

export function formatScore(value: number): string {
  return SCORE.format(value);
}

export function formatStoredBytes(bytes: number): string {
  if (bytes >= SMALLEST_GIGABYTES) {
    return GIGABYTES.format(bytes / GIGABYTE);
  }
  if (bytes <= LARGEST_KILOBYTES) {
    return KILOBYTES.format(Math.ceil(bytes / KILOBYTE));
  }
  const unit = bytes < SMALLEST_WHOLE_MEGABYTES ? FEW_MEGABYTES : MEGABYTES;
  return unit.format(bytes / MEGABYTE);
}

export function formatBytes(bytes: number): string {
  if (bytes < KIB) {
    return BYTES.format(bytes);
  }
  let value = bytes / KIB;
  let unit = FILE_KILOBYTES;
  for (const larger of FILE_LARGER_UNITS) {
    if (value < KIB) {
      break;
    }
    value /= KIB;
    unit = larger;
  }
  return unit.format(value);
}

export function formatChange(value: number): string {
  return withTypographicMinus(CHANGE, value);
}

export function formatCount(value: number): string {
  return COUNT.format(value);
}

export function formatCompactCount(value: number): string {
  return COMPACT.format(value).toLowerCase();
}

export function formatNames(names: readonly string[]): string {
  if (names.length < 2) {
    return names.join("");
  }
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

export function pluralOf(count: number, noun: Noun): string {
  return PLURAL.select(count) === "one" ? noun.one : noun.other;
}

export function formatCounted(count: number, noun: Noun): string {
  return `${COUNT.format(count)} ${pluralOf(count, noun)}`;
}

export function formatDays(days: number): string {
  return days === 365
    ? "1 year"
    : formatCounted(days, { one: "day", other: "days" });
}

export function formatDuration(ms: number): string {
  const elapsed = Math.max(0, ms);
  const seconds = Math.round(elapsed / SECOND_MS);
  if (seconds < 60) {
    return DURATION_SECONDS.format(seconds);
  }
  const minutes = Math.round(elapsed / MINUTE_MS);
  if (minutes < 60) {
    return DURATION_MINUTES.format(minutes);
  }
  return DURATION_HOURS.format(Math.round(elapsed / HOUR_MS));
}

export function formatPercentChange(ratio: number): string {
  return withTypographicMinus(PERCENT_CHANGE, ratio);
}

export function formatPercent(ratio: number): string {
  return PERCENT.format(ratio);
}

export function formatSeconds(value: number): string {
  return SECONDS.format(value);
}
