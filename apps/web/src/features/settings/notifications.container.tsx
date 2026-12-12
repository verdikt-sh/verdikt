import { exceptionCodeOf } from "@repo/sdk/electron-client";

import {
  useOpenNotificationSettings,
  useSendTestNotification,
} from "~/api/notification.mutations";
import { useNotificationPermission } from "~/api/notification.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader, PageSection } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { NotificationSwitchRow } from "~/features/settings/components/notification-switch-row";
import { NotificationsBlockedNotice } from "~/features/settings/components/notifications-blocked-notice";
import { hostPlatform } from "~/lib/host";
import { NOTIFICATION_KIND_ICONS } from "~/lib/notification-kind";
import { notify, notifySaveRefused } from "~/lib/notify";

const KIND_ROWS = [
  {
    name: "notifyReplyFinished",
    kind: "reply-finished",
    title: "A session finished answering",
    description: "Its agent is done and waits for your next prompt.",
  },
  {
    name: "notifyNeedsYou",
    kind: "needs-you",
    title: "A session needs you",
    description: "Its agent asks for a permission or a question's answer.",
  },
  {
    name: "notifyComments",
    kind: "comment",
    title: "Someone comments",
    description: "On one of your documents, or in a thread you wrote in.",
  },
  {
    name: "notifyStorage",
    kind: "storage",
    title: "An organization runs out of storage",
    description: "One you own or administer, when it nears a limit.",
  },
] as const;

type SystemCopy = {
  blocked: string;
  opensSettings: boolean;
  sound: string;
  elsewhere: string;
};

const MACOS_COPY: SystemCopy = {
  blocked: "macOS blocks Verdikt's notifications.",
  opensSettings: true,
  sound: "Silent while macOS Focus is on.",
  elsewhere: "macOS shows it",
};

const SYSTEM_COPY: Record<string, SystemCopy> = {
  darwin: MACOS_COPY,
  linux: {
    blocked: "Your desktop shows none of Verdikt's notifications.",
    opensSettings: false,
    sound: "Outside Verdikt, your desktop decides whether it plays one.",
    elsewhere: "your desktop shows it",
  },
};

function notifyFailure(error: unknown): void {
  notify(exceptionCodeOf(error) ?? "UNEXPECTED");
}

export function NotificationsContainer({
  platform = hostPlatform,
}: {
  platform?: string | null;
}) {
  const system = SYSTEM_COPY[platform ?? "darwin"] ?? MACOS_COPY;
  const preferences = usePreferences();
  const permission = useNotificationPermission();
  const savePreference = useSavePreference(notifySaveRefused);
  const sendTest = useSendTestNotification(notifyFailure);
  const openSystemSettings = useOpenNotificationSettings(notifyFailure);

  if (preferences.data === undefined) {
    return null;
  }
  return (
    <Page>
      <PageHeader
        title="Notifications"
        description="What Verdikt tells you while you are elsewhere."
      />
      {permission.data === "blocked" && (
        <NotificationsBlockedNotice
          message={system.blocked}
          onOpenSystemSettings={
            system.opensSettings
              ? () => {
                  openSystemSettings.mutate({});
                }
              : null
          }
        />
      )}
      <div className="flex flex-col gap-6">
        <PageSection title="Notify me when">
          <Card size="list">
            {KIND_ROWS.map((row) => (
              <NotificationSwitchRow
                key={row.name}
                title={row.title}
                description={row.description}
                icon={NOTIFICATION_KIND_ICONS[row.kind]}
                checked={preferences.data[row.name]}
                onCheckedChange={(value) => {
                  savePreference({ name: row.name, value });
                }}
              />
            ))}
          </Card>
        </PageSection>
        <PageSection title="Sound">
          <Card size="list">
            <NotificationSwitchRow
              title="Play a sound"
              description={system.sound}
              checked={preferences.data.notificationSound}
              onCheckedChange={(value) => {
                savePreference({ name: "notificationSound", value });
              }}
            />
          </Card>
        </PageSection>
        <div>
          <Button
            variant="outline"
            disabled={sendTest.isPending}
            onClick={() => {
              sendTest.mutate({});
            }}
          >
            Send a test notification
          </Button>
        </div>
        <p className="text-note-muted">
          Inside Verdikt, a notification shows in the top-right corner. When you
          are in another app, {system.elsewhere}. Nothing shows for the session
          or document you are looking at.
        </p>
      </div>
    </Page>
  );
}
