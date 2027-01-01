import { CloudOff } from "lucide-react";

import { useNotShared } from "~/api/document-sharing.queries";
import { Banner } from "~/components/ui/banner";
import { COMMENTS_STILL_GO } from "~/lib/sent-kinds";

export function NotSharedBanner({
  taskId,
  name,
}: {
  taskId: string;
  name: string | null;
}) {
  const text = useNotShared(taskId).get(name ?? "") ?? null;
  return text === null ? null : (
    <Banner
      tone="muted"
      role="status"
      icon={<CloudOff aria-hidden="true" />}
      title={`${text}.`}
      note={COMMENTS_STILL_GO}
    />
  );
}
