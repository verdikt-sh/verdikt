import type { Device, Member, ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Link, Navigate } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";

import {
  useRemoveMember,
  useRenameAccount,
  useSignOutDevice,
} from "~/api/server.mutations";
import { useDevices, useMembers, useServer } from "~/api/server.queries";
import { useDisconnect } from "~/api/sync.mutations";
import { useLiveUpdates } from "~/api/sync.queries";
import { useUnsentElsewhere } from "~/api/unsent.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { DisconnectDialog } from "~/components/disconnect-dialog";
import { OrganisationTile } from "~/components/organisation-tile";
import { SharingPaused } from "~/components/sharing-paused";
import { Button } from "~/components/ui/button";
import { AccountNameField } from "~/features/settings/components/account-name-field";
import { DevicesSection } from "~/features/settings/components/devices-section";
import {
  MemberDialogs,
  type OpenMemberDialog,
} from "~/features/settings/components/member-dialogs";
import { MembersSection } from "~/features/settings/components/members-section";
import {
  type Confirmation,
  OrganizationConfirmation,
} from "~/features/settings/components/organization-confirmation";
import { ServerLine } from "~/features/settings/components/server-line";
import { ServerVersion } from "~/features/settings/components/server-version";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import {
  memberValuesOf,
  useMemberRefusal,
} from "~/features/settings/hooks/use-member-refusal";
import { useServerRowSync } from "~/features/settings/hooks/use-organization-sync";
import { useReadFailure } from "~/features/settings/hooks/use-read-failure";
import { NOT_SYNCING } from "~/features/settings/lib/organization-sync";
import { connectionOf } from "~/hooks/use-current-connection";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useNotSent } from "~/hooks/use-not-sent";
import {
  noticeSessionEnded,
  useServerCheck,
  useSessionEndedNotice,
} from "~/hooks/use-server-check";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { theirDevices } from "~/lib/device-count";
import { deviceName } from "~/lib/device-name";
import { notify, notifyFailure } from "~/lib/notify";
import { ROLE_LABELS } from "~/lib/role-labels";
import { settingsPath } from "~/lib/settings-section";
import { sharingPauseOf } from "~/lib/sharing-pause";
import { NOTHING_NOT_SENT, notSentTotal } from "~/lib/unsent-item";

type OrganizationContainerProps = {
  orgId: string;
  uploadWhenShown: ReactNode;
  notSentWhenShown?: ReactNode;
};

type AccountNameProps = { orgId: string; name: string; host: string };

type JoinOrLeaveProps = {
  orgId: string;
  organisation: string;
  notSent: number;
};

function AccountName({ orgId, name, host }: AccountNameProps) {
  const rename = useRenameAccount();
  const [refusals, setRefusals] = useState(0);
  const asked = useRef(0);
  const send = (next: string): void => {
    asked.current += 1;
    const turn = asked.current;
    rename.mutateAsync({ orgId, name: next }).catch((error: unknown) => {
      if (turn === asked.current) {
        setRefusals((count) => count + 1);
      }
      notifyFailure(error, { code: "UNEXPECTED", values: { server: host } });
    });
  };
  return <AccountNameField key={refusals} name={name} onRename={send} />;
}

function AccountLine({ connection }: { connection: ServerConnection }) {
  const { account, orgId, server } = connection;
  return (
    <SettingLine
      title="You"
      detail={`${account.email} · ${ROLE_LABELS[account.role]}`}
    >
      {account.name !== null && (
        <AccountName orgId={orgId} name={account.name} host={server.host} />
      )}
    </SettingLine>
  );
}

function JoinOrLeave({ orgId, organisation, notSent }: JoinOrLeaveProps) {
  const disconnect = useDisconnect();
  const [asking, setAsking] = useState(false);
  const confirm = (): void => {
    disconnect.mutateAsync(orgId).then(
      () => {
        setAsking(false);
        notify("SYNC.DISCONNECTED");
      },
      (error: unknown) => {
        setAsking(false);
        notifyFailure(error, "UNEXPECTED");
      },
    );
  };
  return (
    <SettingGroup title="Join or leave">
      <SettingLine
        title="Join another organization"
        detail="Your tasks stay where they are."
      >
        <Button asChild variant="outline" size="sm">
          <Link to="/settings/organization/connect">Join…</Link>
        </Button>
      </SettingLine>
      <SettingLine
        title={`Disconnect from ${organisation}`}
        detail="Your tasks in it come back to Personal."
      >
        <Button
          variant="destructive"
          size="sm"
          onClick={() => {
            setAsking(true);
          }}
        >
          Disconnect
        </Button>
      </SettingLine>
      {asking && (
        <DisconnectDialog
          organisation={organisation}
          notSent={notSent}
          busy={disconnect.isPending}
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={confirm}
        />
      )}
    </SettingGroup>
  );
}

function useNotSentIn(orgId: string, hostSyncsIt: boolean): number {
  const syncedNotSent = notSentTotal(useNotSent() ?? NOTHING_NOT_SENT);
  const countedFromElsewhere = useUnsentElsewhere().get(orgId) ?? 0;
  return hostSyncsIt ? syncedNotSent : countedFromElsewhere;
}

function LeaveUnknownOrganisation({
  server,
}: {
  server: { isPending: boolean; isFetching: boolean };
}) {
  const stillReading = server.isPending || server.isFetching;
  return stillReading ? null : (
    <Navigate to={settingsPath("organizations")} replace />
  );
}

export function OrganizationContainer({
  orgId,
  uploadWhenShown,
  notSentWhenShown,
}: OrganizationContainerProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const server = useServer();
  const shown = useShownSpace();
  const connection = connectionOf(server.data, orgId);
  const hostSyncsIt = shown.current === orgId;
  const signOutDevice = useSignOutDevice(orgId);
  const removeMember = useRemoveMember(orgId);
  const pause = sharingPauseOf(connection);
  const manages = connection !== null && connection.account.role !== "member";
  const devices = useDevices(orgId, connection !== null && pause === null);
  const members = useMembers(orgId, manages && pause === null);
  const paused = pause !== null;
  const [dialog, setDialog] = useState<OpenMemberDialog | null>(null);
  const [asked, setAsked] = useState<Confirmation | null>(null);
  const [before, setBefore] = useState(paused);
  if (before !== paused) {
    setBefore(paused);
    setDialog(null);
    setAsked(null);
  }
  const devicesFailure = useReadFailure(devices);
  const refusal = useMemberRefusal(members, connection);
  useSessionEndedNotice(connection, devices.error);
  useSessionEndedNotice(connection, members.error);
  const unreachable = useShownUnreachable(connection?.link ?? null);
  const { check, checking } = useServerCheck(connection, unreachable);
  const shownSync = useServerRowSync();
  const shownLive = useLiveUpdates();
  const notSentCount = useNotSentIn(orgId, hostSyncsIt);
  const sync = hostSyncsIt ? shownSync : NOT_SYNCING;
  const live = hostSyncsIt ? shownLive : true;

  if (connection === null) {
    return <LeaveUnknownOrganisation server={server} />;
  }
  const signOut = (device: Device): void => {
    signOutDevice.mutateAsync({ orgId, deviceId: device.id }).then(
      () => {
        notify("DEVICE.SIGNED_OUT", { device: deviceName(device) });
      },
      (error: unknown) => {
        if (exceptionCodeOf(error) === "SERVER.SESSION_ENDED") {
          noticeSessionEnded(error, connection);
          return;
        }
        notifyFailure(error, {
          code: "UNEXPECTED",
          values: {
            server: connection.server.host,
            device: deviceName(device),
          },
        });
      },
    );
  };
  const close = (): void => {
    setDialog(null);
  };
  const failed = (error: unknown, member?: Member): void => {
    if (refusal.settle(error, member)) {
      close();
      return;
    }
    notifyFailure(error, {
      code: "UNEXPECTED",
      values: memberValuesOf(connection, member),
    });
  };
  const refused = (error: unknown, member?: Member): void => {
    if (refusal.settle(error, member)) {
      close();
    }
  };
  const remove = (member: Member): void => {
    removeMember.mutateAsync({ orgId, memberId: member.id }).then(
      ({ devicesSignedOut }) => {
        if (devicesSignedOut === 0) {
          notify("MEMBER.REMOVED_NO_DEVICE", { name: member.name });
          return;
        }
        notify("MEMBER.REMOVED", {
          name: member.name,
          devices: theirDevices(devicesSignedOut),
        });
      },
      (error: unknown) => {
        failed(error, member);
      },
    );
  };
  return (
    <Page>
      <PageHeader
        titleRef={title}
        title={connection.organisation.name}
        mark={<OrganisationTile name={connection.organisation.name} />}
      />
      {hostSyncsIt && uploadWhenShown}
      {hostSyncsIt && notSentWhenShown}
      {manages &&
        (pause === null ? (
          <MembersSection
            members={members.data?.members}
            failed={refusal.listFailed}
            retrying={members.isFetching}
            listedAt={members.dataUpdatedAt}
            organisation={connection.organisation.name}
            onRetry={() => {
              void members.refetch();
            }}
            onInvite={(opener) => {
              setDialog({ kind: "invite", opener });
            }}
            onReset={(member, opener) => {
              setDialog({ kind: "reset", member, opener });
            }}
            onRemove={(member, focus) => {
              setAsked({ kind: "remove", member, focus });
            }}
          />
        ) : (
          <div className="mb-9">
            <SharingPaused title="The member list is paused" pause={pause} />
          </div>
        ))}
      <SettingGroup title="Connection">
        <ServerLine
          server={connection.server}
          unreachable={unreachable}
          retrying={checking}
          paused={paused}
          sync={sync}
          live={live}
          onRetry={check}
        />
        <ServerVersion orgId={orgId} />
        <AccountLine connection={connection} />
      </SettingGroup>
      {(devices.data !== undefined || !paused) && (
        <DevicesSection
          devices={devices.data?.devices}
          failed={devicesFailure !== null}
          retrying={devices.isFetching}
          listedAt={devices.dataUpdatedAt}
          onRetry={() => {
            void devices.refetch();
          }}
          onSignOut={(device, focus) => {
            setAsked({ kind: "signOut", device, focus });
          }}
        />
      )}
      <JoinOrLeave
        orgId={orgId}
        organisation={connection.organisation.name}
        notSent={notSentCount}
      />
      <MemberDialogs
        open={dialog}
        connection={connection}
        onClose={close}
        onRefused={refused}
        onFailed={failed}
      />
      <OrganizationConfirmation
        asked={asked}
        organisation={connection.organisation.name}
        onClose={() => {
          setAsked(null);
        }}
        onRemove={remove}
        onSignOut={signOut}
      />
    </Page>
  );
}
