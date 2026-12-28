import type { Amount } from "@repo/sdk";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { cn } from "~/lib/cn";
import { amountText } from "~/lib/cost-format";
import { notKnownTexts } from "~/lib/not-known-text";

type CostAmountProps = { amount: Amount; tone?: "default" | "muted" };

export function CostAmount({ amount, tone = "default" }: CostAmountProps) {
  const isKnown = amount.usd !== null;
  const isPartial = isKnown && amount.notKnown.length > 0;
  const text = (
    <span
      className={cn(
        "tabular-nums",
        (tone === "muted" || !isKnown) && "text-muted-foreground",
      )}
    >
      {amountText(amount)}
      {isPartial && (
        <>
          <span aria-hidden="true" className="ml-0.5 text-muted-foreground">
            +
          </span>
          <span className="sr-only"> and a part that is not known</span>
        </>
      )}
    </span>
  );
  const [why, ...others] = notKnownTexts(amount.notKnown);
  if (why === undefined) {
    return text;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{text}</TooltipTrigger>
      <TooltipContent>
        {others.length === 0
          ? why
          : `${why} And ${String(others.length)} more ${others.length === 1 ? "reason" : "reasons"}.`}
      </TooltipContent>
    </Tooltip>
  );
}
