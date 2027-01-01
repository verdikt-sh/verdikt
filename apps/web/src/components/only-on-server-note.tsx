import { Cloud } from "lucide-react";

import { Button } from "~/components/ui/button";
import { formatCounted, formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import type { OnlyOnServer } from "~/lib/only-on-server";

const ITEMS = { one: "item", other: "items" };

type OnlyOnServerNoteProps = {
  organisation: string;
  only: OnlyOnServer;
  isReachable: boolean;
  otherwise: string;
};

export function OnlyOnServerNote({
  organisation,
  only: { count, bytes, isComingBack, bringBack },
  isReachable,
  otherwise,
}: OnlyOnServerNoteProps) {
  const held = `${formatCounted(count, ITEMS)}, ${formatStoredBytes(bytes)}, ${count === 1 ? "is" : "are"} kept only on the server of ${organisation}.`;
  return (
    <div className="mb-3 flex items-start gap-2.5 text-body">
      <Cloud
        aria-hidden="true"
        className="mt-0.5 size-3.5 shrink-0 text-warning"
      />
      <div className="flex flex-1 flex-col items-start gap-2">
        <span>
          {isReachable
            ? `${held} ${otherwise}`
            : `${held} ${MESSAGES["DEVICE_STORAGE.NOTHING_COMES_BACK"].text} ${otherwise}`}
        </span>
        {isReachable ? (
          <Button
            variant="outline"
            size="sm"
            disabled={isComingBack}
            onClick={bringBack}
          >
            {isComingBack ? "Bringing back…" : "Bring back first"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
