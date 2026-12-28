import type { OrganisationServerUpdate } from "@repo/sdk";

import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import { MESSAGES } from "~/lib/messages";
import { isUpdating, serverUpdateMessage } from "~/lib/server-update-state";

type ServerVersionLineProps = {
  update: OrganisationServerUpdate;
  onAsk: (opener: HTMLElement) => void;
  onDismiss: () => void;
};

function detailOf(update: OrganisationServerUpdate): string {
  const { version, offered, progress } = update;
  if (progress !== null) {
    const message = serverUpdateMessage(update);
    return [message?.text, message?.detail]
      .filter((part) => part !== undefined)
      .join(". ");
  }
  const runs = version ?? "Unknown";
  return offered === null ? runs : `${runs} · ${offered.version} is out`;
}

export function ServerVersionLine({
  update,
  onAsk,
  onDismiss,
}: ServerVersionLineProps) {
  const { offered, progress } = update;
  const updating = isUpdating(update);
  return (
    <SettingLine title="Server version" detail={detailOf(update)}>
      {progress !== null && !updating && (
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      )}
      {offered !== null && (
        <Button
          size="sm"
          variant="outline"
          disabled={updating}
          onClick={(event) => {
            onAsk(event.currentTarget);
          }}
        >
          {updating ? "Updating…" : MESSAGES["SERVER_UPDATE.OFFERED"].action}
        </Button>
      )}
    </SettingLine>
  );
}
