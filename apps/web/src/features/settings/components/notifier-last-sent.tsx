import type { SentNotification } from "@repo/sdk/notification";
import { CircleCheck, CircleX, Clock } from "lucide-react";

import { useSentNotifications } from "~/api/notification.queries";
import { ErrorLine } from "~/components/error-line";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { sentAtText, sentText } from "~/features/settings/lib/notifier-tool";
import { useNow } from "~/hooks/use-now";
import { MESSAGES } from "~/lib/messages";

function OutcomeIcon({ outcome }: Pick<SentNotification, "outcome">) {
  switch (outcome) {
    case "sending":
    case "waiting": {
      return (
        <Clock
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      );
    }
    case "interrupted":
    case "failed": {
      return (
        <CircleX
          aria-hidden="true"
          className="size-4 shrink-0 text-destructive"
        />
      );
    }
    case "stopped":
    case "sent": {
      return (
        <CircleCheck
          aria-hidden="true"
          className="size-4 shrink-0 text-success"
        />
      );
    }
  }
}

export function NotifierLastSent({ name }: { name: string }) {
  const { data: sent, isError } = useSentNotifications(name);
  const now = useNow();
  return (
    <SettingGroup title="Last sent">
      {sent === undefined && isError && (
        <div className="py-3">
          <ErrorLine
            id="notifier-sent-error"
            text={MESSAGES["NOTIFICATION.SENT_NOT_LOADED"].text}
          />
        </div>
      )}
      {sent?.length === 0 && <SettingNote>Nothing sent yet.</SettingNote>}
      {sent !== undefined && sent.length > 0 && (
        <ul aria-label="Last sent" className="divide-y divide-border/60">
          {sent.map((one) => (
            <li key={one.callId}>
              <SettingLine
                icon={<OutcomeIcon outcome={one.outcome} />}
                title={
                  <span className="min-w-0 wrap-anywhere">{one.title}</span>
                }
                detail={sentText(one)}
              >
                <span className="text-count-muted">
                  {sentAtText(one.sentAt, now)}
                </span>
              </SettingLine>
            </li>
          ))}
        </ul>
      )}
    </SettingGroup>
  );
}
