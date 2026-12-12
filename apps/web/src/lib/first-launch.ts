import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import { FIRST_LAUNCH_MARK } from "~/lib/first-launch-mark";
import { preferencesQuery } from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";
import { notifySaveRefused } from "~/lib/notify";

function firstLaunchSeen(): boolean {
  try {
    return (
      localStorage.getItem(FIRST_LAUNCH_MARK.key) === FIRST_LAUNCH_MARK.value
    );
  } catch {
    return false;
  }
}

function rememberFirstLaunch(): void {
  try {
    localStorage.setItem(FIRST_LAUNCH_MARK.key, FIRST_LAUNCH_MARK.value);
  } catch {
    return;
  }
}

export async function guardFirstLaunch({
  context,
}: {
  context: { queryClient: QueryClient };
}): Promise<void> {
  if (firstLaunchSeen()) {
    return;
  }
  const preferences = await loadQuery(context.queryClient, preferencesQuery());
  if (preferences.firstLaunch === "pending") {
    throw redirect({ to: "/first-launch", replace: true });
  }
  rememberFirstLaunch();
}

export function completeFirstLaunch(write: () => Promise<unknown>): void {
  if (firstLaunchSeen()) {
    return;
  }
  rememberFirstLaunch();
  write().catch((error: unknown) => {
    notifySaveRefused(error);
  });
}
