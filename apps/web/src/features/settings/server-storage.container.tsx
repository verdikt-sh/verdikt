import type {
  InsightsStorage,
  InsightsStorageInput,
  ServerConnection,
} from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useSendRules, useServerStorage } from "~/api/server-storage.queries";
import { useServer } from "~/api/server.queries";
import { useStorageStatus } from "~/api/storage-status.queries";
import { useLeaving } from "~/api/sync.mutations";
import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { SharingPaused } from "~/components/sharing-paused";
import { StorageAlertBanner } from "~/components/storage-alert-banner";
import { Button } from "~/components/ui/button";
import { useStoragePolicies } from "~/features/settings/api/server-storage.queries";
import { OrganisationList } from "~/features/settings/components/organisation-list";
import {
  LimitSection,
  LimitShown,
} from "~/features/settings/components/server-storage/limit-section";
import { SectionProblem } from "~/features/settings/components/server-storage/section-problem";
import { SentSection } from "~/features/settings/components/server-storage/sent-section";
import { ServerPolicyQuestionDialog } from "~/features/settings/components/server-storage/server-policy-question";
import { ServerPolicyTable } from "~/features/settings/components/server-storage/server-policy-table";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { useServerPolicyChange } from "~/features/settings/hooks/use-server-policy-change";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShowSpace } from "~/hooks/use-current-organisation";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { formatLongDay } from "~/lib/date-format";
import { readsEveryone } from "~/lib/insights-access";
import { MESSAGES, messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";
import { fullestOf } from "~/lib/storage-alert-text";
import { inKindOrder } from "~/lib/stored-kinds";

type OfConnection = { connection: ServerConnection };

const TITLE = "Server storage";

const NO_SIZES: ReadonlyMap<string, number> = new Map();

export function ServerStorageContainer() {
  const { connection, isPending } = useCurrentConnection();
  const pause = useSharingPause();
  if (isPending) {
    return null;
  }
  if (connection === null) {
    return <NoOrganisationShown />;
  }
  if (pause !== null) {
    return (
      <Page width="settings">
        <PageHeader title={TITLE} />
        <SharingPaused
          title={MESSAGES["SERVER_STORAGE.PAUSED"].text}
          pause={pause}
        />
      </Page>
    );
  }
  return readsEveryone(connection) ? (
    <ManagedStorage key={connection.orgId} connection={connection} />
  ) : (
    <ReadStorage key={connection.orgId} connection={connection} />
  );
}

function NoOrganisationShown() {
  const organisations = useServer().data?.connections ?? [];
  const showSpace = useShowSpace();
  const leaving = useLeaving();
  const connected = organisations.length > 0;
  return (
    <Page>
      <PageHeader
        title={TITLE}
        description={
          connected
            ? `Open an organization to see what its server keeps. Personal tasks stay on ${THIS_DEVICE.device}.`
            : "What members send to an organization, and what its server keeps. You are in no organization."
        }
      />
      {connected ? (
        <OrganisationList
          organisations={organisations}
          leaving={leaving}
          onOpen={showSpace}
        />
      ) : (
        <Button asChild variant="outline" size="sm">
          <Link to="/settings/organization">Connect to an organization</Link>
        </Button>
      )}
    </Page>
  );
}

function ServerStoragePage({
  connection,
  action,
  children,
}: OfConnection & { action?: ReactNode; children: ReactNode }) {
  const whose = `What members send to ${connection.organisation.name}, and what its server keeps.`;
  return (
    <Page width="settings">
      <PageHeader
        title={TITLE}
        description={
          action === undefined
            ? `${whose} Only owners and admins can change it.`
            : whose
        }
        action={action}
      />
      {children}
    </Page>
  );
}

function ManagedStorage({ connection }: OfConnection) {
  const input = { orgId: connection.orgId, period: "30d" } as const;
  const sent = useSendRules(connection.orgId);
  const storage = useServerStorage(input);
  const alert = fullestOf(useStorageStatus(connection.orgId)?.detail ?? []);
  return (
    <ServerStoragePage
      connection={connection}
      action={
        <Button asChild variant="ghost" size="sm">
          <Link to="/insights" search={{ tab: "storage" }}>
            See usage in Insights
          </Link>
        </Button>
      }
    >
      {alert !== undefined && (
        <div className="mb-6">
          <StorageAlertBanner alert={alert} offersSettings={false} />
        </div>
      )}
      <SentSection connection={connection} sent={sent} manages />
      {storage.isPending ? (
        <ServerPolicyLoading />
      ) : storage.data === undefined ? (
        <SettingGroup title="What the server keeps">
          <SectionProblem
            error={storage.error}
            connection={connection}
            retrying={storage.isFetching}
            onRetry={() => {
              void storage.refetch();
            }}
          />
        </SettingGroup>
      ) : (
        <>
          <ServerPolicySection input={input} storage={storage.data} />
          <LimitSection input={input} storage={storage.data} />
        </>
      )}
    </ServerStoragePage>
  );
}

function ServerPolicyLoading() {
  return (
    <SettingGroup title="What the server keeps">
      <LoadingIndicator />
    </SettingGroup>
  );
}

function HeldNote({ until }: { until: string | null }) {
  return until === null ? null : (
    <SettingNote>
      {
        messageOf("SERVER_STORAGE.DELETIONS_HELD", {
          day: formatLongDay(Date.parse(until)),
        }).text
      }
    </SettingNote>
  );
}

function ServerPolicyFoot() {
  return (
    <SettingNote>
      “Stop receiving” deletes nothing: members' apps hold what they cannot
      send, and say so.
    </SettingNote>
  );
}

function ServerPolicySection({
  input,
  storage,
}: {
  input: InsightsStorageInput;
  storage: InsightsStorage;
}) {
  const { kinds, fixedKinds, limit, heldUntil } = storage;
  const { question, editOf, start, undo } = useServerPolicyChange(input);
  const knowsNewRules = limit !== null;
  return (
    <SettingGroup title="What the server keeps">
      <HeldNote until={heldUntil} />
      <ServerPolicyTable
        rows={inKindOrder(kinds).map(
          ({
            kind,
            policy,
            bytes,
            percent,
            runningOut,
            canStop,
            heldBytes,
            pending,
          }) => {
            const edit = editOf(kind);
            return {
              kind,
              rules: { ...policy, ...edit },
              canStop,
              isSaving: edit !== null,
              bytes,
              percent,
              runningOut,
              heldBytes: heldBytes ?? 0,
              pending,
            };
          },
        )}
        fixedBytes={new Map(fixedKinds.map(({ kind, bytes }) => [kind, bytes]))}
        showsSizes
        knowsNewRules={knowsNewRules}
        hasLimit={limit !== null && limit.maxBytes !== null}
        changes={{
          onEdit: start,
          onUndo: undo,
        }}
      />
      {knowsNewRules ? (
        <ServerPolicyFoot />
      ) : (
        <SettingNote>
          {MESSAGES["SERVER_STORAGE.KEPT_TOO_OLD"].text}
        </SettingNote>
      )}
      {question !== null && <ServerPolicyQuestionDialog question={question} />}
    </SettingGroup>
  );
}

function ReadStorage({ connection }: OfConnection) {
  const sent = useSendRules(connection.orgId);
  const kept = useStoragePolicies(connection.orgId);
  return (
    <ServerStoragePage connection={connection}>
      <SentSection connection={connection} sent={sent} manages={false} />
      {kept.isPending ? (
        <ServerPolicyLoading />
      ) : kept.data === undefined ? (
        <SettingGroup title="What the server keeps">
          {exceptionCodeOf(kept.error) === "SERVER.TOO_OLD" ? (
            <SettingLine
              title={MESSAGES["SERVER_STORAGE.KEPT_NOT_TOLD"].text}
            />
          ) : (
            <SectionProblem
              error={kept.error}
              connection={connection}
              retrying={kept.isFetching}
              onRetry={() => {
                void kept.refetch();
              }}
            />
          )}
        </SettingGroup>
      ) : (
        <>
          <SettingGroup title="What the server keeps">
            <HeldNote until={kept.data.heldUntil} />
            <ServerPolicyTable
              rows={inKindOrder(kept.data.kinds).map(
                ({ kind, pending, ...rules }) => ({
                  kind,
                  rules,
                  canStop: false,
                  isSaving: false,
                  bytes: null,
                  percent: null,
                  runningOut: false,
                  heldBytes: 0,
                  pending:
                    pending === null
                      ? null
                      : { effectiveAt: pending.effectiveAt, bytes: null },
                }),
              )}
              fixedBytes={NO_SIZES}
              showsSizes={false}
              knowsNewRules
              hasLimit={kept.data.limit.maxBytes !== null}
              changes={null}
            />
            <ServerPolicyFoot />
          </SettingGroup>
          <LimitShown limit={kept.data.limit} />
        </>
      )}
    </ServerStoragePage>
  );
}
