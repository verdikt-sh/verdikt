import type { Amount } from "@repo/sdk";

import { CostAmount } from "~/components/cost-amount";

export function RowAmount({ amount }: { amount: Amount | null }) {
  return amount === null ? null : (
    <span className="min-w-11 shrink-0 text-right text-detail-muted">
      <span className="sr-only">Cost </span>
      <CostAmount amount={amount} tone="muted" />
    </span>
  );
}
