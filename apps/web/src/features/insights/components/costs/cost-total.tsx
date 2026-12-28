import type { CostReport } from "@repo/sdk";
import { CircleHelp } from "lucide-react";

import { CostAmount } from "~/components/cost-amount";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { NotCounted } from "~/features/insights/components/costs/not-counted";
import { MESSAGES } from "~/lib/messages";

type CostTotalProps = {
  report: Pick<CostReport, "total" | "uncounted">;
  title: string;
};

export function CostTotal({
  report: { total, uncounted },
  title,
}: CostTotalProps) {
  return (
    <div className="flex flex-col items-start gap-0.5">
      <div role="group" aria-label="Total" className="text-view-title">
        <CostAmount amount={total} />
      </div>
      <div className="flex items-center text-item-detail-muted">
        {title} · Estimated at API prices
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost-muted"
              size="dot"
              className="ml-0.5"
              aria-label="What estimated means"
            >
              <CircleHelp aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{MESSAGES["COST.ESTIMATED"].text}</TooltipContent>
        </Tooltip>
      </div>
      <NotCounted uncounted={uncounted} notKnown={total.notKnown} />
    </div>
  );
}
