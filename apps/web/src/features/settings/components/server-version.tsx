import { useState } from "react";

import { useAcknowledgeServerUpdate } from "~/api/server-update.mutations";
import { useServerUpdate } from "~/api/server-update.queries";
import { ServerUpdateQuestion } from "~/components/server-update-question";
import { ServerVersionLine } from "~/features/settings/components/server-version-line";
import { useUpdateServer } from "~/hooks/use-update-server";

export function ServerVersion({ orgId }: { orgId: string }) {
  const { update, rereading, reread } = useServerUpdate(orgId);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const acknowledge = useAcknowledgeServerUpdate(orgId);
  const start = useUpdateServer(update);
  if (update === null) {
    return null;
  }
  return (
    <>
      <ServerVersionLine
        update={update}
        rereading={rereading}
        onAsk={setOpener}
        onReread={reread}
        onDismiss={() => {
          acknowledge.mutate({ orgId });
        }}
      />
      <ServerUpdateQuestion
        update={update}
        opener={opener}
        onClose={() => {
          setOpener(null);
        }}
        onUpdate={start}
      />
    </>
  );
}
