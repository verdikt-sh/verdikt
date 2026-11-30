export type BootSamples = { coldMs: number; warmMs: readonly number[] };

export type BootFigure = { name: string; value: number };

export function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

export function secondFastest(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[1] ?? Number.NaN;
}

export function bootFigures({ coldMs, warmMs }: BootSamples): BootFigure[] {
  return [
    { name: "second fastest warm start", value: secondFastest(warmMs) },
    { name: "warm median", value: median(warmMs) },
    { name: "cold start", value: coldMs },
  ];
}

export function brokenFigures(figures: readonly BootFigure[]): string[] {
  return figures
    .filter(({ value }) => !Number.isFinite(value) || value <= 0)
    .map(({ name, value }) => `${name} measured ${String(value)} ms`);
}
