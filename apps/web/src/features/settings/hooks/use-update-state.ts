import type { PublishedRelease } from "@repo/sdk";
import { useEffect } from "react";

import { useNewerRelease } from "~/api/release.queries";
import {
  type ReleaseCheckState,
  useReleaseCheckState,
} from "~/features/settings/api/release-check.queries";
import { useUpdateBlocked } from "~/hooks/use-update-blocked";
import { useUpdateReady } from "~/hooks/use-update-ready";
import { hostAvailable, requestUpdate } from "~/lib/host";

export type UpdateState =
  | ({
      status: "ready" | "outside-applications" | "downloading" | "newer";
    } & PublishedRelease)
  | { status: ReleaseCheckState };

export function useUpdateState(): UpdateState {
  const newer = useNewerRelease();
  const ready = useUpdateReady();
  const blocked = useUpdateBlocked();
  const check = useReleaseCheckState();
  const version = newer?.version ?? null;
  useEffect(() => {
    if (version !== null) {
      requestUpdate(version);
    }
  }, [version]);
  if (newer === null) {
    return { status: check };
  }
  if (ready === newer.version) {
    return { status: "ready", ...newer };
  }
  if (blocked === "outside-applications") {
    return { status: "outside-applications", ...newer };
  }
  if (hostAvailable && blocked === null) {
    return { status: "downloading", ...newer };
  }
  return { status: "newer", ...newer };
}
