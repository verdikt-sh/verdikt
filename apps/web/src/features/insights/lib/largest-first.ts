import type { StoredBar } from "~/features/insights/lib/stored-bar";
import { formatCount } from "~/lib/format";

export function largestFirst(
  bars: readonly StoredBar[],
  most: number,
): StoredBar[] {
  const sorted = bars
    .filter(({ bytes }) => bytes > 0)
    .toSorted((one, other) => other.bytes - one.bytes);
  const rest = sorted.slice(most);
  return rest.length < 2
    ? sorted
    : [
        ...sorted.slice(0, most),
        {
          key: "rest",
          name: `${formatCount(rest.length)} others`,
          bytes: rest.reduce((sum, { bytes }) => sum + bytes, 0),
        },
      ];
}
