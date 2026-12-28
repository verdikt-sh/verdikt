import type { SyncStatus } from "@repo/sdk";

import { useSyncStatus } from "~/api/sync.queries";
import { UploadCard } from "~/features/settings/components/upload-card";
import { useCurrentConnection } from "~/hooks/use-current-connection";

type Upload = Extract<SyncStatus, { state: "uploading" }>;

function uploadOf(status: SyncStatus): Upload | null {
  return status.state === "uploading" ? status : null;
}

export function UploadCardContainer() {
  const upload = useSyncStatus(uploadOf).data ?? null;
  const organisation =
    useCurrentConnection().connection?.organisation.name ?? null;
  if (upload === null || organisation === null) {
    return null;
  }
  return (
    <UploadCard
      organisation={organisation}
      again={upload.again}
      tasks={upload.tasks}
      documents={upload.documents}
      percent={upload.percent}
    />
  );
}
