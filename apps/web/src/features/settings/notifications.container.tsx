import {
  useChooseNotificationEvent,
  useOpenNotificationSettings,
  useSendTestNotification,
} from "~/api/notification.mutations";
import {
  useNotificationPermission,
  useNotificationPlaces,
} from "~/api/notification.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { useKnownConnections } from "~/api/server.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { Button } from "~/components/ui/button";
import { NotificationEventGroups } from "~/features/settings/components/notification-event-groups";
import { NotificationPlacesGroup } from "~/features/settings/components/notification-places";
import { NotificationsBlockedNotice } from "~/features/settings/components/notifications-blocked-notice";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingSwitch } from "~/features/settings/components/setting-line";
import {
  eventGroups,
  NOTIFICATION_SETTINGS,
} from "~/features/settings/lib/notification-settings";
import { DEVICE_PLACE } from "~/features/settings/lib/notifier-tool";
import { hostPlatform } from "~/lib/host";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure, notifySaveRefused } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";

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
  const places = useNotificationPlaces();
  const permission = useNotificationPermission();
  const savePreference = useSavePreference(notifySaveRefused);
  const sendTest = useSendTestNotification(notifyRefusal);
  const choose = useChooseNotificationEvent((error) => {
    notifySaveRefused(error);
  });
  const openSystemSettings = useOpenNotificationSettings(notifyRefusal);

  if (
    preferences.data === undefined ||
    pending ||
    (places.data === undefined && !places.isError)
  ) {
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
      {places.data === undefined ? (
        <div className="mb-9">
          <ErrorLine
            id="notification-places-error"
            text={MESSAGES["NOTIFICATION.PLACES_NOT_LOADED"].text}
          />
        </div>
      ) : (
        <>
          <NotificationPlacesGroup tools={places.data.tools}>
            <Button
              size="sm"
              variant="outline"
              aria-label={`Send a test to ${DEVICE_PLACE}`}
              disabled={sendTest.isPending}
              onClick={() => {
                sendTest.mutate({});
              }}
            >
              Send a test
            </Button>
          </NotificationPlacesGroup>
          <NotificationEventGroups
            groups={eventGroups(inOrganisation)}
            places={places.data}
            onChoose={choose.mutate}
          />
        </>
      )}
      <SettingGroup title={`On ${THIS_DEVICE.device}`}>
        <SettingSwitch
          setting={NOTIFICATION_SETTINGS.notificationSound}
          detail="One sound when several arrive at once."
          checked={preferences.data.notificationSound}
          onCheckedChange={(value) => {
            savePreference({ name: "notificationSound", value });
          }}
        />
        <SettingSwitch
          setting={NOTIFICATION_SETTINGS.keepAwake}
          detail={`A sleeping ${THIS_DEVICE.noun} runs nothing and sends nothing. The screen still turns off.`}
          checked={preferences.data.keepAwake}
          onCheckedChange={(value) => {
            savePreference({ name: "keepAwake", value });
          }}
        />
      </SettingGroup>
    </Page>
  );
}
