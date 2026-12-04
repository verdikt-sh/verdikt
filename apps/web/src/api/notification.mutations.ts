import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { notificationPermissionQuery } from "~/lib/host-queries";
export function useSendTestNotification(onFailed: (error: unknown) => void) {
  const queryClient = useQueryClient();
  return useMutation(
    orpc.notification.test.mutationOptions({
      onSuccess: (permission) => {
        queryClient.setQueryData(
          notificationPermissionQuery().queryKey,
          permission,
        );
      },
      onError: onFailed,
    }),
  );
}

export function useOpenNotificationSettings(
  onFailed: (error: unknown) => void,
) {
  return useMutation(
    orpc.notification.openSystemSettings.mutationOptions({
      onError: onFailed,
    }),
  );
}
