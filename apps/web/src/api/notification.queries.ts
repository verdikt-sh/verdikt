import { useQuery } from "@tanstack/react-query";

import { notificationPermissionQuery } from "~/lib/host-queries";
import {
  notificationPlacesQuery,
  sentNotificationsQuery,
} from "~/lib/notification-queries";

export function useNotificationPermission() {
  return useQuery({
    ...notificationPermissionQuery(),
    select: (answer) => answer.permission,
  });
}

export function useNotificationPlaces() {
  return useQuery(notificationPlacesQuery());
}

export function useSentNotifications(name: string) {
  return useQuery({
    ...sentNotificationsQuery(name),
    select: ({ sent }) => sent,
  });
}
