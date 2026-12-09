import { accountEmailSchema, type Device, type Member } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { type ReactNode, useState } from "react";

import {
  useConnect,
  useRemoveMember,
  useRenameAccount,
  useSignOutDevice,
} from "~/api/server.mutations";
import { useDevices, useMembers, useServer } from "~/api/server.queries";
import { useDisconnect } from "~/api/sync.mutations";
import { useSyncAnnouncement } from "~/api/sync.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ExportButton } from "~/components/export-button";
import { SharingPaused } from "~/components/sharing-paused";
import { SyncAnnouncement } from "~/components/sync-announcement";
import { AccountNameField } from "~/features/settings/components/account-name-field";
import {
  type ConnectError,
  ConnectForm,
  type ConnectValues,
} from "~/features/settings/components/connect-form";
import { DevicesSection } from "~/features/settings/components/devices-section";
import { DisconnectCard } from "~/features/settings/components/disconnect-card";
import { DisconnectDialog } from "~/features/settings/components/disconnect-dialog";
import { InviteDialog } from "~/features/settings/components/invite-dialog";
import { MembersSection } from "~/features/settings/components/members-section";
import { OnlyCopyNotice } from "~/features/settings/components/only-copy-notice";
import { OrganizationCard } from "~/features/settings/components/organization-card";
import {
  type Confirmation,
  OrganizationConfirmation,
} from "~/features/settings/components/organization-confirmation";
import { ResetPasswordDialog } from "~/features/settings/components/reset-password-dialog";
import {
  memberValuesOf,
  useMemberRefusal,
} from "~/features/settings/hooks/use-member-refusal";
import { useOrganizationSync } from "~/features/settings/hooks/use-organization-sync";
import { useExport } from "~/hooks/use-export";
import {
  useServerCheck,
  useSessionEndedNotice,
} from "~/hooks/use-server-check";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { theirDevices } from "~/lib/device-count";
import { deviceName } from "~/lib/device-name";
import { type MessageCode, messageOf } from "~/lib/messages";
import { notify } from "~/lib/notify";

type Attempt = { error: ConnectError | null; failed: boolean };

type OpenDialog =
  | { kind: "invite"; opener: HTMLElement | null }
  | { kind: "reset"; member: Member; opener: HTMLElement | null }
  | null;

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//iu;

const FIELD_OF: Partial<Record<MessageCode, ConnectError["field"]>> = {
  "CONNECT.UNREACHABLE": "server",
  "SERVER.ADDRESS_INVALID": "server",
  "SERVER.APP_TOO_OLD": "server",
  "SERVER.TOO_OLD": "server",
  "SERVER.SIGN_IN_REFUSED": "credentials",
  "SERVER.EMAIL_REQUIRED": "email",
  "SERVER.EMAIL_INVALID": "email",
  "CONNECT.PASSWORD_REQUIRED": "password",
};

type OrganizationContainerProps = { upload: ReactNode; setUp: ReactNode };

function hostOf(server: string): string {
  const typed = server.trim();
  return (
    URL.parse(SCHEME.test(typed) ? typed : `https://${typed}`)?.host ?? typed
  );
}

function codeOfFailure(error: unknown): MessageCode {
  const code = exceptionCodeOf(error);
  if (code === "SERVER.UNREACHABLE") {
    return "CONNECT.UNREACHABLE";
  }
  return code ?? "UNEXPECTED";
}

function codeOfUnfit({
  server,
  email,
  password,
}: ConnectValues): MessageCode | null {
  if (server.trim() === "") {
    return "SERVER.ADDRESS_INVALID";
  }
  if (email === "") {
    return "SERVER.EMAIL_REQUIRED";
  }
  if (!accountEmailSchema.safeParse(email).success) {
    return "SERVER.EMAIL_INVALID";
  }
  return password === "" ? "CONNECT.PASSWORD_REQUIRED" : null;
}

function errorOf(code: MessageCode, server: string): ConnectError {
  return {
    field: FIELD_OF[code] ?? "form",
    text: messageOf(code, { server: hostOf(server) }).text,
    offline: code === "CONNECT.UNREACHABLE",
  };
}

function SoloAnnouncement() {
  const announcement = useSyncAnnouncement();
  return (
    <SyncAnnouncement counts={announcement.data ?? null} organisation={null} />
  );
}

function AccountName({ name, host }: { name: string; host: string }) {
  const rename = useRenameAccount();
  const [refusals, setRefusals] = useState(0);
  return (
    <AccountNameField
      key={refusals}
      name={name}
      onRename={(next) => {
        rename.mutate(
          { name: next },
          {
            onError: (error) => {
              setRefusals((count) => count + 1);
              notify(exceptionCodeOf(error) ?? "UNEXPECTED", { server: host });
            },
          },
        );
      }}
    />
  );
}

function Disconnecting({ organisation }: { organisation: string }) {
  const disconnect = useDisconnect();
  const [asking, setAsking] = useState(false);
  const confirm = (): void => {
    disconnect.mutateAsync().then(
      () => {
        setAsking(false);
        notify("SYNC.DISCONNECTED");
      },
      (error: unknown) => {
        setAsking(false);
        notify(exceptionCodeOf(error) ?? "UNEXPECTED");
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
  const server = useServer();
  const connect = useConnect();
  const signOutDevice = useSignOutDevice();
  const removeMember = useRemoveMember();
  const pause = useSharingPause();
  const connection = server.data?.connection ?? null;
  const manages = connection !== null && connection.account.role !== "member";
  const devices = useDevices(connection !== null && pause === null);
  const members = useMembers(manages && pause === null);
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
  const work = useExport();
  const [attempt, setAttempt] = useState<Attempt>({
    error: null,
    failed: false,
  });

  if (server.data === undefined) {
    return null;
  }
  if (connection !== null) {
    const signOut = (device: Device): void => {
      signOutDevice.mutate(
        { deviceId: device.id },
        {
          onSuccess: () => {
            notify("DEVICE.SIGNED_OUT", { device: deviceName(device) });
          },
          onError: (error) => {
            const code = exceptionCodeOf(error) ?? "UNEXPECTED";
            if (code !== "SERVER.SESSION_ENDED") {
              notify(code, {
                server: connection.server.host,
                device: deviceName(device),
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
      notify(
        exceptionCodeOf(error) ?? "UNEXPECTED",
        memberValuesOf(connection, member),
      );
    };
    const refused = (error: unknown, member?: Member): void => {
      if (refusal.settle(error, member)) {
        close();
      }
    };
    const remove = (member: Member): void => {
      removeMember.mutate(
        { memberId: member.id },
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
            <AccountName name={name} host={connection.server.host} />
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
        <Disconnecting organisation={connection.organisation.name} />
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
      <ConnectForm
        announcement={<SoloAnnouncement />}
        pending={connect.isPending}
        error={attempt.error}
        failedBefore={attempt.failed}
        onConnect={(typed) => {
          const values = { ...typed, email: typed.email.trim() };
          const unfit = codeOfUnfit(values);
          if (unfit !== null) {
            setAttempt(({ failed }) => ({
              error: errorOf(unfit, values.server),
              failed,
            }));
            return;
          }
          setAttempt(({ failed }) => ({ error: null, failed }));
          connect.mutate(values, {
            onError: (error) => {
              setAttempt({
                error: errorOf(codeOfFailure(error), values.server),
                failed: true,
              });
            },
          });
        }}
      />
      {setUp}
    </Page>
  );
}
