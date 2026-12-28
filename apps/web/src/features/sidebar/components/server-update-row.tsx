import type { OrganisationServerUpdate } from "@repo/sdk";
import {
  CircleCheck,
  LoaderCircle,
  type LucideIcon,
  Server,
  TriangleAlert,
  X,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import { SERVER_UPDATE_GUIDE_URL } from "~/config/links";
import { cn } from "~/lib/cn";
import { MESSAGES } from "~/lib/messages";
import { openOutside } from "~/lib/open-outside";
import { isUpdating, serverUpdateMessage } from "~/lib/server-update-state";

type ServerUpdateRowProps = {
  update: OrganisationServerUpdate;
  onAsk: (opener: HTMLElement) => void;
  onDismiss: () => void;
};

type Mark = { icon: LucideIcon; tone: string };

function markOf({ progress }: OrganisationServerUpdate): Mark {
  switch (progress?.phase) {
    case "updating":
    case "migrating": {
      return {
        icon: LoaderCircle,
        tone: "animate-spin text-muted-foreground motion-reduce:animate-none",
      };
    }
    case "done": {
      return { icon: CircleCheck, tone: "text-success" };
    }
    case "failed":
    case "late": {
      return { icon: TriangleAlert, tone: "text-warning" };
    }
    case undefined: {
      return { icon: Server, tone: "text-info" };
    }
  }
}

function RowActions({
  update: { offered, progress },
  onAsk,
}: Pick<ServerUpdateRowProps, "update" | "onAsk">) {
  const phase = progress?.phase ?? "offered";
  const asks = offered !== null && (phase === "offered" || phase === "failed");
  const guides = phase === "failed" || phase === "late";
  if (!asks && !guides) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-x-3">
      {asks && (
        <Button
          variant="inline-link"
          size="inline"
          onClick={(event) => {
            onAsk(event.currentTarget);
          }}
        >
          {phase === "failed"
            ? "Try again"
            : MESSAGES["SERVER_UPDATE.OFFERED"].action}
        </Button>
      )}
      {guides && (
        <Button
          variant="inline-link"
          size="inline"
          onClick={() => {
            openOutside(SERVER_UPDATE_GUIDE_URL);
          }}
        >
          Open the guide
        </Button>
      )}
    </div>
  );
}

export function ServerUpdateRow({
  update,
  onAsk,
  onDismiss,
}: ServerUpdateRowProps) {
  const message = serverUpdateMessage(update);
  if (message === null) {
    return null;
  }
  const { icon: Icon, tone } = markOf(update);
  return (
    <div className="flex items-start gap-2 px-2.5 py-2">
      <Icon
        aria-hidden="true"
        className={cn("mt-px size-3.5 shrink-0", tone)}
      />
      <div role="status" className="min-w-0 flex-1 text-row">
        <div className="font-medium wrap-anywhere">{message.text}</div>
        {message.detail === undefined ? null : (
          <div className="text-muted-foreground">{message.detail}</div>
        )}
        <RowActions update={update} onAsk={onAsk} />
      </div>
      {isUpdating(update) ? null : (
        <Button
          variant="ghost-muted"
          size="icon-xs"
          aria-label="Dismiss"
          className="-mt-0.5 -mr-1 shrink-0"
          onClick={onDismiss}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
