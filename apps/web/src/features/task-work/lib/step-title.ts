import { formatCount } from "~/lib/format";

export function stepTitleOf(
  id: string,
  { round, ofRun }: { round: number; ofRun: string | null },
): string {
  return [id, round > 0 ? `round ${formatCount(round + 1)}` : null, ofRun]
    .filter((part) => part !== null)
    .join(" · ");
}
