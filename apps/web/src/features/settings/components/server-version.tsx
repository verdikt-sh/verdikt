import { useState } from "react";

import { useAcknowledgeServerUpdate } from "~/api/server-update.mutations";
import { useServerUpdates } from "~/api/server-update.queries";
import { ServerUpdateDialog } from "~/components/server-update-dialog";
import { ServerVersionLine } from "~/features/settings/components/server-version-line";
import { useUpdateServer } from "~/hooks/use-update-server";

export function ServerVersion({ orgId }: { orgId: string }) {
  const update = useServerUpdates().find((one) => one.orgId === orgId) ?? null;
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const acknowledge = useAcknowledgeServerUpdate();
  const start = useUpdateServer();
  if (update === null) {
    return null;
  }
  return (
    <>
      <ServerVersionLine
        update={update}
        onAsk={setOpener}
        onDismiss={() => {
          acknowledge.mutate({ orgId });
        }}
      />
      {opener !== null && update.offered !== null && (
        <ServerUpdateDialog
          update={update}
          offered={update.offered}
          focus={{ opener, moveOn: () => undefined }}
          onClose={() => {
            setOpener(null);
          }}
          onUpdate={() => {
            start(update);
          }}
        />
      )}
    </>
  );
}
