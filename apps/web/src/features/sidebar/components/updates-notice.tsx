import type { OrganisationServerUpdate } from "@repo/sdk";
import { useState } from "react";

import { useNewerRelease } from "~/api/release.queries";
import { useAcknowledgeServerUpdate } from "~/api/server-update.mutations";
import { useServerUpdates } from "~/api/server-update.queries";
import { useServer } from "~/api/server.queries";
import { ServerUpdateQuestion } from "~/components/server-update-question";
import { Card } from "~/components/ui/card";
import { NewerReleaseNotice } from "~/features/sidebar/components/newer-release-notice";
import { ServerUpdateRow } from "~/features/sidebar/components/server-update-row";
import { shownServerUpdate } from "~/features/sidebar/lib/shown-server-update";
import {
  useDismissedServerUpdates,
  useDismissedServerUpdatesActions,
} from "~/features/sidebar/stores/dismissed-server-updates";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useUpdateServer } from "~/hooks/use-update-server";

function useShownServerUpdate(): OrganisationServerUpdate | null {
  const updates = useServerUpdates();
  const connections = useServer().data?.connections ?? [];
  const { current } = useShownSpace();
  const dismissed = useDismissedServerUpdates();
  return shownServerUpdate({ updates, connections, current, dismissed });
}

function ServerPart({ update }: { update: OrganisationServerUpdate }) {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const { dismiss } = useDismissedServerUpdatesActions();
  const { orgId, offered, progress } = update;
  const start = useUpdateServer(update);
  const acknowledge = useAcknowledgeServerUpdate(orgId);
  return (
    <>
      <ServerUpdateRow
        update={update}
        onAsk={setOpener}
        onDismiss={() => {
          const refused = progress === null ? offered?.version : progress.to;
          if (refused !== undefined && progress?.phase !== "done") {
            dismiss(orgId, refused);
          }
          if (progress !== null) {
            acknowledge.mutate({ orgId });
          }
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

export function UpdatesNotice() {
  const release = useNewerRelease();
  const update = useShownServerUpdate();
  if (release === null && update === null) {
    return null;
  }
  return (
    <Card tone="info" size="list" className="mx-2 mt-auto mb-2 shrink-0">
      {release !== null && <NewerReleaseNotice release={release} />}
      {update !== null && <ServerPart key={update.orgId} update={update} />}
    </Card>
  );
}
