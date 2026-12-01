import { Info } from "lucide-react";
import { type ReactNode, useId } from "react";

import { Card } from "~/components/ui/card";

type OnlyCopyNoticeProps = { action?: ReactNode };

export function OnlyCopyNotice({ action }: OnlyCopyNoticeProps) {
  const titleId = useId();
  return (
    <Card
      size="list"
      edge="border"
      role="note"
      aria-labelledby={titleId}
      className="mb-6"
    >
      <div className="flex items-start gap-3 bg-muted/40 px-4 py-3 text-row">
        <Info
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0 flex-1">
          <div id={titleId} className="font-medium">
            The only copy of your work is on this device.
          </div>
          <div className="mt-0.5 text-row-muted">
            Export it from time to time, or connect to a server.
          </div>
        </div>
        {action}
      </div>
    </Card>
  );
}
