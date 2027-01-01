import type { DeviceStorageOverview } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useEveryAgentNamed } from "~/api/agent.queries";
import { Button } from "~/components/ui/button";
import { useOnlyOnServer } from "~/features/settings/api/device-storage.queries";
import { SettingGroup } from "~/features/settings/components/setting-group";
import {
  SettingLine,
  SettingSwitch,
} from "~/features/settings/components/setting-line";
import { FamilyDot } from "~/features/settings/components/storage/family-dot";
import { StoredSizeText } from "~/features/settings/components/storage/stored-size-text";
import { useStorageChange } from "~/features/settings/hooks/use-storage-change";
import { serverKeepsText } from "~/features/settings/lib/server-keeps";
import { STORAGE_SETTINGS } from "~/features/settings/lib/storage-settings";
import {
  sizeOfFamily,
  type StorageView,
} from "~/features/settings/lib/storage-view";
import { formatCounted, formatStoredBytes } from "~/lib/format";

function AgentFiles({ view }: { view: StorageView }) {
  const change = useStorageChange();
  return (
    <SettingSwitch
      title="Also remove the agent's own file"
      detail={`${useEveryAgentNamed()} keep one too. Only for the conversations moved, never the others.`}
      checked={view.choices.removeAgentFiles}
      onCheckedChange={(removeAgentFiles) => {
        change.mutate({ type: "device", settings: { removeAgentFiles } });
      }}
    />
  );
}

function OnlyOnServer({ view }: { view: StorageView }) {
  const { size, organisations } = useOnlyOnServer(view.scope);
  if (size.count === 0) {
    return null;
  }
  const rules = view.organisations
    .filter(({ scope }) => organisations.includes(scope))
    .map(({ scope, serverKeeps }) =>
      serverKeepsText({
        name: view.nameOf(scope),
        what: "conversations",
        keeps: serverKeeps,
      }),
    );
  return (
    <SettingLine
      title="Conversations only on the server"
      detail={[
        `${formatCounted(size.count, { one: "conversation", other: "conversations" })} of yours, ${formatStoredBytes(size.bytes)}. ${size.count === 1 ? "Bring it back to read or continue it." : "Bring them back to read or continue them."}`,
        ...rules,
      ].join(" ")}
    >
      <Button asChild variant="outline" size="sm">
        <Link
          to="/settings/storage/browse"
          search={{
            scope: view.scope,
            where: "server",
            kind: "conversations",
            group: "task",
            select: "all",
          }}
        >
          Bring back…
        </Link>
      </Button>
    </SettingLine>
  );
}

export function YourTasks({
  view,
  overview,
  children,
}: {
  view: StorageView;
  overview: DeviceStorageOverview | null;
  children: ReactNode;
}) {
  const { scope, isDefault, organisations } = view;
  const moves = organisations.some(
    (settings) =>
      (isDefault || settings.scope === scope) &&
      settings.keep.conversations !== null,
  );
  return (
    <SettingGroup
      setting={STORAGE_SETTINGS["storage-tasks"]}
      mark={<FamilyDot family="tasks" />}
      note={
        <StoredSizeText
          size={sizeOfFamily(overview, { family: "tasks", scope })}
        />
      }
    >
      {children}
      {moves ? <AgentFiles view={view} /> : null}
      <OnlyOnServer view={view} />
    </SettingGroup>
  );
}
