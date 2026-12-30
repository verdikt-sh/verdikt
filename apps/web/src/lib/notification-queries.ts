import type { QueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { rereadEvenIfPreloading } from "~/lib/reread";

export function notificationPlacesQuery() {
  return orpc.notification.places.queryOptions();
}

export function sentNotificationsQuery(name: string) {
  return orpc.notification.sent.queryOptions({ input: { name } });
}

export function placeWriteKey() {
  return orpc.notification.choose.mutationKey();
}

export function rereadNotificationPlaces(queryClient: QueryClient): void {
  if (queryClient.isMutating({ mutationKey: placeWriteKey() }) === 0) {
    void rereadEvenIfPreloading(queryClient, orpc.notification.places.key());
  }
}

export function rereadSentNotifications(queryClient: QueryClient): void {
  void rereadEvenIfPreloading(queryClient, orpc.notification.sent.key());
}
