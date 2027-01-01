import type { Device, Member, ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";

import {
  useRemoveMember,
  useRenameAccount,
  useSignOutDevice,
} from "~/api/server.mutations";
import { useDevices, useMembers, useServer } from "~/api/server.queries";
import { useDisconnect, useLeaving } from "~/api/sync.mutations";
import { useLiveUpdates } from "~/api/sync.queries";
import { DisconnectQuestion } from "~/components/app-shell/disconnect-question";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ExportButton } from "~/components/export-button";
import { OrganisationTile } from "~/components/organisation-tile";
import { SharingPaused } from "~/components/sharing-paused";
import { Button } from "~/components/ui/button";
import { AccessLinkContainer } from "~/features/settings/access-link.container";
import { AccountNameField } from "~/features/settings/components/account-name-field";
import { DevicesSection } from "~/features/settings/components/devices-section";
import {
  MemberDialogs,
  type OpenMemberDialog,
} from "~/features/settings/components/member-dialogs";
import { MembersSection } from "~/features/settings/components/members-section";
import { OrganisationList } from "~/features/settings/components/organisation-list";
import {
  type Confirmation,
  OrganizationConfirmation,
} from "~/features/settings/components/organization-confirmation";
import { SentLine } from "~/features/settings/components/sent-line";
import { ServerLine } from "~/features/settings/components/server-line";
import { ServerVersion } from "~/features/settings/components/server-version";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { ConnectContainer } from "~/features/settings/connect.container";
import {
  memberValuesOf,
  useMemberRefusal,
} from "~/features/settings/hooks/use-member-refusal";
import { useServerRowSync } from "~/features/settings/hooks/use-organization-sync";
import { useReadFailure } from "~/features/settings/hooks/use-read-failure";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShowSpace } from "~/hooks/use-current-organisation";
import { useExport } from "~/hooks/use-export";
import { useNotSent } from "~/hooks/use-not-sent";
import {
  noticeSessionEnded,
  useServerCheck,
  useSessionEndedNotice,
} from "~/hooks/use-server-check";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { theirDevices } from "~/lib/device-count";
import { deviceName } from "~/lib/device-name";
import { notify, notifyFailure } from "~/lib/notify";
import { ROLE_LABELS } from "~/lib/role-labels";
import { NOTHING_NOT_SENT, notSentTotal } from "~/lib/unsent-item";

type OrganizationContainerProps = {
  upload: ReactNode;
  notSent?: ReactNode;
};

type AccountNameProps = { orgId: string; name: string; host: string };

type JoinOrLeaveProps = { orgId: string; organisation: string };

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

function JoinOrLeave({ orgId, organisation }: JoinOrLeaveProps) {
  const connections = useServer().data?.connections ?? [];
  const link = connections.find((one) => one.orgId === orgId)?.link;
  const disconnect = useDisconnect();
  const notSent = useNotSent() ?? NOTHING_NOT_SENT;
  const [asking, setAsking] = useState(false);
  const confirm = (leavesBehind: boolean): void => {
    disconnect.mutateAsync({ orgId, leavesBehind }).then(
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
        <DisconnectQuestion
          orgId={orgId}
          organisation={organisation}
          notSent={notSentTotal(notSent)}
          isReachable={link !== "unreachable"}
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

export function OrganizationContainer({
  upload,
  notSent,
}: OrganizationContainerProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const current = useCurrentConnection();
  const { orgId, connection } = current;
  const [listedOrgId, setListedOrgId] = useState(orgId);
  if (orgId !== null && orgId !== listedOrgId) {
    setListedOrgId(orgId);
  }
  const signOutDevice = useSignOutDevice(orgId);
  const removeMember = useRemoveMember(orgId);
  const pause = useSharingPause();
  const manages = connection !== null && connection.account.role !== "member";
  const devices = useDevices(
    listedOrgId,
    connection !== null && pause === null,
  );
  const members = useMembers(listedOrgId, manages && pause === null);
  const paused = pause !== null;
  const [dialog, setDialog] = useState<OpenMemberDialog | null>(null);
  const [asked, setAsked] = useState<Confirmation | null>(null);
  const [before, setBefore] = useState({ paused, orgId });
  if (before.paused !== paused || before.orgId !== orgId) {
    setBefore({ paused, orgId });
    setDialog(null);
    setAsked(null);
  }
  const devicesFailure = useReadFailure(devices);
  const refusal = useMemberRefusal(members);
  useSessionEndedNotice(devices.error);
  useSessionEndedNotice(members.error);
  const unreachable = useShownUnreachable(connection?.link ?? null);
  const { check, checking } = useServerCheck(unreachable);
  const sync = useServerRowSync();
  const live = useLiveUpdates();

  if (current.isPending) {
    return null;
  }
  if (connection !== null) {
    const shown = connection.orgId;
    const signOut = (device: Device): void => {
      signOutDevice.mutateAsync({ orgId: shown, deviceId: device.id }).then(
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
      removeMember.mutateAsync({ orgId: shown, memberId: member.id }).then(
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
        {upload}
        {notSent}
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
          <ServerVersion orgId={shown} />
          <AccountLine connection={connection} />
          <SentLine connection={connection} />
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
          orgId={shown}
          organisation={connection.organisation.name}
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
  return <PersonalOrganization />;
}

function PersonalOrganization() {
  const organisations = useServer().data?.connections ?? [];
  const showSpace = useShowSpace();
  const leaving = useLeaving();
  const work = useExport();
  const connected = organisations.length > 0;
  return (
    <Page>
      <PageHeader
        title="Organization"
        description={
          connected
            ? "Open an organization to manage it. Personal tasks stay on this device."
            : "Share documents and comments with your team. Verdikt works without it."
        }
      />
      {connected && (
        <OrganisationList
          organisations={organisations}
          leaving={leaving}
          onOpen={showSpace}
        />
      )}
      <ConnectContainer />
      <AccessLinkContainer />
      {!connected && (
        <SettingGroup title="Until then">
          <SettingLine
            title="The only copy of your work is on this device"
            detail="Export it from time to time."
          >
            <ExportButton pending={work.pending} onExport={work.run} />
          </SettingLine>
        </SettingGroup>
      )}
    </Page>
  );
}
