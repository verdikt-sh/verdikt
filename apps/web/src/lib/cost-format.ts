import type { Amount } from "@repo/sdk";

import { formatPercent } from "~/lib/format";

const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const ONE_CENT = 0.01;

const HALF_A_CENT = 0.005;

const ONE_PERCENT = 0.01;

export const NO_AMOUNT = "–";

const NOT_KNOWN = "Not known";

export function formatUsd(usd: number): string {
  return usd > 0 && usd < HALF_A_CENT
    ? `<${USD.format(ONE_CENT)}`
    : USD.format(usd);
}

export function amountText({ usd }: Pick<Amount, "usd">): string {
  return usd === null ? NOT_KNOWN : formatUsd(usd);
}

export function formatShare(usd: number, total: number): string {
  if (total <= 0) {
    return NO_AMOUNT;
  }
  const share = usd / total;
  return share > 0 && share < ONE_PERCENT / 2
    ? `<${formatPercent(ONE_PERCENT)}`
    : formatPercent(share);
}
