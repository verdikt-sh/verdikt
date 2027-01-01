const MOST_STEPS = 4;

const NICE = [1, 2, 5, 10];

function niceStep(smallest: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(smallest));
  const nice = NICE.find((multiple) => multiple * magnitude >= smallest) ?? 10;
  return nice * magnitude;
}

export function niceScale(
  most: number,
  mostSteps = MOST_STEPS,
): { top: number; ticks: number[] } {
  const step = niceStep(Math.max(1, most / mostSteps));
  const steps = Math.max(1, Math.ceil(most / step));
  return {
    top: steps * step,
    ticks: Array.from(
      { length: steps + 1 },
      (_, index) => (steps - index) * step,
    ),
  };
}
