import type { Device, Member } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { type ReactNode, useState } from "react";

import {
  useRemoveMember,
  useRenameAccount,
  useSignOutDevice,
} from "~/api/server.mutations";
import { useDevices, useMembers, useServer } from "~/api/server.queries";
import { useDisconnect, useLeaving } from "~/api/sync.mutations";
import { Page, PageHeader } from "~/components/app-shell/page";
import { DisconnectDialog } from "~/components/disconnect-dialog";
import { ExportButton } from "~/components/export-button";
import { SharingPaused } from "~/components/sharing-paused";
import { AccountNameField } from "~/features/settings/components/account-name-field";
import { DevicesSection } from "~/features/settings/components/devices-section";
import { DisconnectCard } from "~/features/settings/components/disconnect-card";
import { InviteDialog } from "~/features/settings/components/invite-dialog";
import { MembersSection } from "~/features/settings/components/members-section";
import { OnlyCopyNotice } from "~/features/settings/components/only-copy-notice";
import { OrganisationList } from "~/features/settings/components/organisation-list";
import { OrganizationCard } from "~/features/settings/components/organization-card";
import {
  type Confirmation,
  OrganizationConfirmation,
} from "~/features/settings/components/organization-confirmation";
import { ResetPasswordDialog } from "~/features/settings/components/reset-password-dialog";
import { ConnectContainer } from "~/features/settings/connect.container";
import {
  memberValuesOf,
  useMemberRefusal,
} from "~/features/settings/hooks/use-member-refusal";
import { useOrganizationSync } from "~/features/settings/hooks/use-organization-sync";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShowSpace } from "~/hooks/use-current-organisation";
import { useExport } from "~/hooks/use-export";
import {
  useServerCheck,
  useSessionEndedNotice,
} from "~/hooks/use-server-check";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { theirDevices } from "~/lib/device-count";
import { deviceName } from "~/lib/device-name";
import { notify, notifyFailure } from "~/lib/notify";

type OpenDialog =
  | { kind: "invite"; opener: HTMLElement | null }
  | { kind: "reset"; member: Member; opener: HTMLElement | null }
  | null;

type OrganizationContainerProps = { upload: ReactNode; setUp: ReactNode };

type AccountNameProps = { orgId: string; name: string; host: string };

type DisconnectingProps = { orgId: string; organisation: string };

function AccountName({ orgId, name, host }: AccountNameProps) {
  const rename = useRenameAccount();
  const [refusals, setRefusals] = useState(0);
  return (
    <AccountNameField
      key={refusals}
      name={name}
      onRename={(next) => {
        rename.mutate(
          { orgId, name: next },
          {
            onError: (error) => {
              setRefusals((count) => count + 1);
              notifyFailure(error, {
                code: "UNEXPECTED",
                values: { server: host },
              });
            },
          },
        );
      }}
    />
  );
}

function Disconnecting({ orgId, organisation }: DisconnectingProps) {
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
    <>
      <DisconnectCard
        onDisconnect={() => {
          setAsking(true);
        }}
      />
      {asking && (
        <DisconnectDialog
          organisation={organisation}
          busy={disconnect.isPending}
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={confirm}
        />
      )}
    </>
  );
}

export function OrganizationContainer({
  upload,
  setUp,
}: OrganizationContainerProps) {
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
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [asked, setAsked] = useState<Confirmation | null>(null);
  const [pausedBefore, setPausedBefore] = useState(paused);
  if (pausedBefore !== paused) {
    setPausedBefore(paused);
    if (paused) {
      setDialog(null);
      setAsked(null);
    }
  }
  const refusal = useMemberRefusal(members.error);
  useSessionEndedNotice(devices.error);
  useSessionEndedNotice(signOutDevice.error);
  useSessionEndedNotice(members.error);
  useSessionEndedNotice(removeMember.error);
  const unreachable = useShownUnreachable(connection?.link ?? null);
  const { check, checking } = useServerCheck(unreachable);
  const sync = useOrganizationSync();

  if (current.isPending) {
    return null;
  }
  if (connection !== null) {
    const shown = connection.orgId;
    const signOut = (device: Device): void => {
      signOutDevice.mutate(
        { orgId: shown, deviceId: device.id },
        {
          onSuccess: () => {
            notify("DEVICE.SIGNED_OUT", { device: deviceName(device) });
          },
          onError: (error) => {
            if (exceptionCodeOf(error) !== "SERVER.SESSION_ENDED") {
              notifyFailure(error, {
                code: "UNEXPECTED",
                values: {
                  server: connection.server.host,
                  device: deviceName(device),
                },
              });
            }
          },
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
      removeMember.mutate(
        { orgId: shown, memberId: member.id },
        {
          onSuccess: ({ devicesSignedOut }) => {
            if (devicesSignedOut === 0) {
              notify("MEMBER.REMOVED_NO_DEVICE", { name: member.name });
              return;
            }
            notify("MEMBER.REMOVED", {
              name: member.name,
              devices: theirDevices(devicesSignedOut),
            });
          },
          onError: (error) => {
            failed(error, member);
          },
        },
      );
    };
    return (
      <Page>
        <PageHeader
          title="Organization"
          description="Your documents and comments are shared with this organization."
        />
        {upload}
        <OrganizationCard
          connection={connection}
          unreachable={unreachable}
          retrying={checking}
          paused={paused}
          sync={sync}
          onRetry={check}
          renderName={(name) => (
            <AccountName
              orgId={shown}
              name={name}
              host={connection.server.host}
            />
          )}
        />
        {manages &&
          (pause === null ? (
            <MembersSection
              members={members.data?.members}
              failed={refusal.listFailed}
              organisation={connection.organisation.name}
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
            <SharingPaused title="The member list is paused" pause={pause} />
          ))}
        {dialog?.kind === "invite" && (
          <InviteDialog
            orgId={shown}
            values={{
              ...memberValuesOf(connection),
              organisation: connection.organisation.name,
            }}
            opener={dialog.opener}
            onClose={close}
            onCopied={() => {
              close();
              notify("INVITATION.COPIED");
            }}
            onRefused={(error) => {
              refused(error);
            }}
          />
        )}
        {dialog?.kind === "reset" && (
          <ResetPasswordDialog
            orgId={shown}
            member={dialog.member}
            values={memberValuesOf(connection)}
            opener={dialog.opener}
            onClose={close}
            onCopied={() => {
              close();
              notify("RESET_LINK.COPIED", { name: dialog.member.name });
            }}
            onRefused={(error) => {
              refused(error, dialog.member);
            }}
            onFailed={(error) => {
              failed(error, dialog.member);
            }}
          />
        )}
        <OrganizationConfirmation
          asked={asked}
          organisation={connection.organisation.name}
          onClose={() => {
            setAsked(null);
          }}
          onRemove={remove}
          onSignOut={signOut}
        />
        {devices.data !== undefined && (
          <DevicesSection
            devices={devices.data.devices}
            listedAt={devices.dataUpdatedAt}
            onSignOut={(device, focus) => {
              setAsked({ kind: "signOut", device, focus });
            }}
          />
        )}
        <Disconnecting
          orgId={shown}
          organisation={connection.organisation.name}
        />
      </Page>
    );
  }
  return <PersonalOrganization setUp={setUp} />;
}

function PersonalOrganization({ setUp }: { setUp: ReactNode }) {
  const organisations = useServer().data?.connections ?? [];
  const showSpace = useShowSpace();
  const leaving = useLeaving();
  const work = useExport();
  if (organisations.length > 0) {
    return (
      <Page>
        <PageHeader
          title="Organization"
          description="Personal tasks stay on this device. Open an organization to manage it, or join another one."
        />
        <OrganisationList
          organisations={organisations}
          leaving={leaving}
          onOpen={showSpace}
        />
        <div className="mt-8">
          <ConnectContainer />
        </div>
        {setUp}
      </Page>
    );
  }
  return (
    <Page>
      <PageHeader
        title="Organization"
        description="Verdikt works without a server. Connect to your organization's to share documents and see your team's work."
      />
      <OnlyCopyNotice
        action={
          <ExportButton
            placement="notice"
            pending={work.pending}
            onExport={work.run}
          />
        }
      />
      <div className="mt-8">
        <ConnectContainer />
      </div>
      {setUp}
    </Page>
  );
}
