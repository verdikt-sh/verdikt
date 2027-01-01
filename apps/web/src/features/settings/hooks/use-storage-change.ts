import { useChangeStorageChoices } from "~/features/settings/api/device-storage.mutations";
import { notifySaveRefused } from "~/lib/notify";

export function useStorageChange() {
  return useChangeStorageChoices({ onError: notifySaveRefused });
}
