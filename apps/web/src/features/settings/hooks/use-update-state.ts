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
  | {
      status: "ready" | "outside-applications" | "downloading" | "newer";
      version: string;
      url: string;
    }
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
  const found = { version: newer.version, url: newer.url };
  if (ready === newer.version) {
    return { status: "ready", ...found };
  }
  if (blocked === "outside-applications") {
    return { status: "outside-applications", ...found };
  }
  if (hostAvailable && blocked === null) {
    return { status: "downloading", ...found };
  }
  return { status: "newer", ...found };
}
