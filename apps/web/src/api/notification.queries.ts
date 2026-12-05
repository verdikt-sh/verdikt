import { useQuery } from "@tanstack/react-query";

import { notificationPermissionQuery } from "~/lib/host-queries";

export function useNotificationPermission() {
  return useQuery({
    ...notificationPermissionQuery(),
    select: (answer) => answer.permission,
  });
}
