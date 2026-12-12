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

function unitFormat(unit: string): Intl.NumberFormat {
  return new Intl.NumberFormat("en", {
    style: "unit",
    unit,
    maximumFractionDigits: 1,
  });
}

const KILOBYTES = unitFormat("kilobyte");

const LARGER_UNITS = [unitFormat("megabyte"), unitFormat("gigabyte")];

export function formatBytes(bytes: number): string {
  if (bytes < KIB) {
    return BYTES.format(bytes);
  }
  let value = bytes / KIB;
  let unit = KILOBYTES;
  for (const larger of LARGER_UNITS) {
    if (value < KIB) {
      break;
    }
    value /= KIB;
    unit = larger;
  }
  return unit.format(value);
}

export function formatChange(value: number): string {
  return CHANGE.formatToParts(value)
    .map((part) => (part.type === "minusSign" ? "\u2212" : part.value))
    .join("");
}

export function formatCount(value: number): string {
  return COUNT.format(value);
}

export function formatPercent(ratio: number): string {
  return PERCENT.format(ratio);
}

export function formatSeconds(value: number): string {
  return SECONDS.format(value);
}
