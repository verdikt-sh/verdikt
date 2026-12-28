import type { OrganisationServerUpdate } from "@repo/sdk";
import { useState } from "react";

import { useNewerRelease } from "~/api/release.queries";
import { useAcknowledgeServerUpdate } from "~/api/server-update.mutations";
import { useServerUpdates } from "~/api/server-update.queries";
import { useServer } from "~/api/server.queries";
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
import { loadedCode, loadedComponent } from "~/lib/loaded-code";

const ServerUpdateDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/components/server-update-dialog").then(
        (module) => module.ServerUpdateDialog,
      ),
    "server update question",
  ),
);

function useShownServerUpdate(): OrganisationServerUpdate | null {
  const updates = useServerUpdates();
  const connections = useServer().data?.connections ?? [];
  const { current } = useShownSpace();
  const dismissed = useDismissedServerUpdates();
  return shownServerUpdate({ updates, connections, current, dismissed });
}

function ServerPart({ update }: { update: OrganisationServerUpdate }) {
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const acknowledge = useAcknowledgeServerUpdate();
  const { dismiss } = useDismissedServerUpdatesActions();
  const start = useUpdateServer();
  const { orgId, offered, progress } = update;
  return (
    <>
      <ServerUpdateRow
        update={update}
        onAsk={setOpener}
        onDismiss={() => {
          if (offered !== null) {
            dismiss(orgId, offered.version);
          }
          if (progress !== null) {
            acknowledge.mutate({ orgId });
          }
        }}
      />
      {opener !== null && offered !== null && (
        <ServerUpdateDialog
          update={update}
          offered={offered}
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
