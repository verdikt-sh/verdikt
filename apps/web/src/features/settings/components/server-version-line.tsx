import type { OrganisationServerUpdate } from "@repo/sdk";

import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import { MESSAGES, messageOf } from "~/lib/messages";
import { isUpdating, serverUpdateMessage } from "~/lib/server-update-state";

type ServerVersionLineProps = {
  update: OrganisationServerUpdate;
  rereading: boolean;
  onAsk: (opener: HTMLElement) => void;
  onReread: () => void;
  onDismiss: () => void;
};

function detailOf(update: OrganisationServerUpdate): string {
  const { organisation, version, way, offered, progress } = update;
  if (progress !== null) {
    const message = serverUpdateMessage(update);
    return [message?.text, message?.detail]
      .filter((part) => part !== undefined)
      .join(". ");
  }
  const runs = version ?? "Unknown";
  if (offered === null) {
    return runs;
  }
  const behind = `${runs} · ${offered.version} is out`;
  return way === "unknown"
    ? `${behind}. ${messageOf("SERVER_UPDATE.WAY_UNREAD", { organisation }).text}`
    : behind;
}

export function ServerVersionLine({
  update,
  rereading,
  onAsk,
  onReread,
  onDismiss,
}: ServerVersionLineProps) {
  const { way, offered, progress } = update;
  const updating = isUpdating(update);
  return (
    <SettingLine title="Server version" detail={detailOf(update)}>
      {progress !== null && !updating && (
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      )}
      {offered !== null && way === "unknown" && !updating && (
        <Button
          size="sm"
          variant="outline"
          disabled={rereading}
          onClick={onReread}
        >
          {MESSAGES["SERVER_UPDATE.WAY_UNREAD"].action}
        </Button>
      )}
      {offered !== null && (way !== "unknown" || updating) && (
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
