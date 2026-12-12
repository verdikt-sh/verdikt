import { formatPercentChange } from "~/lib/format";

type DeltaProps = { current: number; previous: number };

export function Delta({ current, previous }: DeltaProps) {
  if (previous === 0) {
    return null;
  }
  return (
    <div className="text-item-detail-muted">
      {formatPercentChange(current / previous - 1)} vs previous period
    </div>
  );
}
