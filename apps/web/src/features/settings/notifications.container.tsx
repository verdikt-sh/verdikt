import {
  useOpenNotificationSettings,
  useSendTestNotification,
} from "~/api/notification.mutations";
import { useNotificationPermission } from "~/api/notification.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { useKnownConnections } from "~/api/server.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { NotificationsBlockedNotice } from "~/features/settings/components/notifications-blocked-notice";
import { SettingGroup } from "~/features/settings/components/setting-group";
import {
  SettingLine,
  SettingSwitch,
} from "~/features/settings/components/setting-line";
import {
  NOTIFICATION_SETTINGS,
  ORGANISATION_NOTIFICATION_SETTINGS,
} from "~/features/settings/lib/notification-settings";
import { hostPlatform } from "~/lib/host";
import { notifyFailure, notifySaveRefused } from "~/lib/notify";

const SESSION_KINDS = [
  {
    name: "notifyNeedsYou",
    detail: "A permission, a question or a flow step waits for your answer.",
  },
  {
    name: "notifyReplyFinished",
    detail: "The agent is done and waits for your next prompt.",
  },
  {
    name: "notifyFlows",
    detail: "A step failed, or the whole run ended.",
  },
] as const;

const ORGANISATION_KINDS = [
  {
    name: "notifyComments",
    detail: "On your documents, or in a thread you wrote in.",
  },
  {
    name: "notifyStorage",
    detail: "For the organizations you own or administer.",
  },
] as const;

type SystemCopy = { blocked: string; opensSettings: boolean };

const MACOS_COPY: SystemCopy = {
  blocked: "macOS blocks Verdikt's notifications.",
  opensSettings: true,
};

const SYSTEM_COPY: Record<string, SystemCopy> = {
  darwin: MACOS_COPY,
  linux: {
    blocked: "Your desktop shows none of Verdikt's notifications.",
    opensSettings: false,
  },
};

function notifyRefusal(error: unknown): void {
  notifyFailure(error, "UNEXPECTED");
}

export function NotificationsContainer({
  platform = hostPlatform,
}: {
  platform?: string | null;
}) {
  const system = SYSTEM_COPY[platform ?? "darwin"] ?? MACOS_COPY;
  const preferences = usePreferences();
  const { connections, pending } = useKnownConnections();
  const permission = useNotificationPermission();
  const savePreference = useSavePreference(notifySaveRefused);
  const sendTest = useSendTestNotification(notifyRefusal);
  const openSystemSettings = useOpenNotificationSettings(notifyRefusal);

  if (preferences.data === undefined || pending) {
    return null;
  }
  const inOrganisation = connections !== null && connections.length > 0;
  return (
    <Page>
      <PageHeader
        title="Notifications"
        description="Nothing shows for the session or document you are looking at."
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
      <SettingGroup title="Sessions">
        {SESSION_KINDS.map(({ name, detail }) => (
          <SettingSwitch
            key={name}
            setting={NOTIFICATION_SETTINGS[name]}
            detail={detail}
            checked={preferences.data[name]}
            onCheckedChange={(value) => {
              savePreference({ name, value });
            }}
          />
        ))}
      </SettingGroup>
      {inOrganisation && (
        <SettingGroup title="Organization">
          {ORGANISATION_KINDS.map(({ name, detail }) => (
            <SettingSwitch
              key={name}
              setting={ORGANISATION_NOTIFICATION_SETTINGS[name]}
              detail={detail}
              checked={preferences.data[name]}
              onCheckedChange={(value) => {
                savePreference({ name, value });
              }}
            />
          ))}
        </SettingGroup>
      )}
      <SettingGroup title="Delivery">
        <SettingSwitch
          setting={NOTIFICATION_SETTINGS.notificationSound}
          detail="One sound when several arrive at once."
          checked={preferences.data.notificationSound}
          onCheckedChange={(value) => {
            savePreference({ name: "notificationSound", value });
          }}
        />
        <SettingLine
          setting={NOTIFICATION_SETTINGS.notificationTest}
          detail="Shows here when Verdikt is in front, through the system otherwise."
        >
          <Button
            size="sm"
            variant="outline"
            aria-label="Send a test notification"
            disabled={sendTest.isPending}
            onClick={() => {
              sendTest.mutate({});
            }}
          >
            Send
          </Button>
        </SettingLine>
      </SettingGroup>
    </Page>
  );
}
