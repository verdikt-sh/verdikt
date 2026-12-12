const COUNT = new Intl.NumberFormat("en");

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

const GIGABYTES = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "gigabyte",
  maximumFractionDigits: 1,
});

const KILOBYTE = 1_000;

const MEGABYTE = 1_000_000;

const GIGABYTE = 1_000_000_000;

const LARGEST_KILOBYTES = 999 * KILOBYTE;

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

export function formatStoredBytes(bytes: number): string {
  if (bytes >= SMALLEST_GIGABYTES) {
    return GIGABYTES.format(bytes / GIGABYTE);
  }
  return bytes > LARGEST_KILOBYTES
    ? MEGABYTES.format(bytes / MEGABYTE)
    : KILOBYTES.format(Math.ceil(bytes / KILOBYTE));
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

export function formatPercentChange(ratio: number): string {
  return withTypographicMinus(PERCENT_CHANGE, ratio);
}

export function formatPercent(ratio: number): string {
  return PERCENT.format(ratio);
}

export function formatSeconds(value: number): string {
  return SECONDS.format(value);
}
