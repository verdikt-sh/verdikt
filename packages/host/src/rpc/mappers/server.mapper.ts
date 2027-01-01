import { AcceptAccessLinkCommand } from "@repo/core/modules/server/commands/accept-access-link/accept-access-link.command";
import { CheckServerCommand } from "@repo/core/modules/server/commands/check-server/check-server.command";
import { ConnectServerCommand } from "@repo/core/modules/server/commands/connect-server/connect-server.command";
import { CreateInvitationLinkCommand } from "@repo/core/modules/server/commands/create-invitation-link/create-invitation-link.command";
import type { CreateInvitationLinkResponseDto } from "@repo/core/modules/server/commands/create-invitation-link/create-invitation-link.response.dto";
import { CreateResetLinkCommand } from "@repo/core/modules/server/commands/create-reset-link/create-reset-link.command";
import { DismissAccessLinkCommand } from "@repo/core/modules/server/commands/dismiss-access-link/dismiss-access-link.command";
import { OpenAccessLinkCommand } from "@repo/core/modules/server/commands/open-access-link/open-access-link.command";
import { RemoveMemberCommand } from "@repo/core/modules/server/commands/remove-member/remove-member.command";
import type { RemoveMemberResponseDto } from "@repo/core/modules/server/commands/remove-member/remove-member.response.dto";
import { RenameAccountCommand } from "@repo/core/modules/server/commands/rename-account/rename-account.command";
import { ResetMemberPasswordCommand } from "@repo/core/modules/server/commands/reset-member-password/reset-member-password.command";
import { RevokeAccessLinkCommand } from "@repo/core/modules/server/commands/revoke-access-link/revoke-access-link.command";
import { SignOutDeviceCommand } from "@repo/core/modules/server/commands/sign-out-device/sign-out-device.command";
import { GetAccessLinkQuery } from "@repo/core/modules/server/queries/get-access-link/get-access-link.query";
import type { GetAccessLinkResponseDto } from "@repo/core/modules/server/queries/get-access-link/get-access-link.response.dto";
import { GetServerQuery } from "@repo/core/modules/server/queries/get-server/get-server.query";
import type { GetServerResponseDto } from "@repo/core/modules/server/queries/get-server/get-server.response.dto";
import { ListDevicesQuery } from "@repo/core/modules/server/queries/list-devices/list-devices.query";
import type { ListDevicesResponseDto } from "@repo/core/modules/server/queries/list-devices/list-devices.response.dto";
import { ListMembersQuery } from "@repo/core/modules/server/queries/list-members/list-members.query";
import type { ListMembersResponseDto } from "@repo/core/modules/server/queries/list-members/list-members.response.dto";
import { ListSignedOutOrganisationsQuery } from "@repo/core/modules/server/queries/list-signed-out-organisations/list-signed-out-organisations.query";
import type { ListSignedOutOrganisationsResponseDto } from "@repo/core/modules/server/queries/list-signed-out-organisations/list-signed-out-organisations.response.dto";
import type {
  AcceptAccessLinkInput,
  AccessLink,
  ConnectServerInput,
  DeviceList,
  DevicesSignedOut,
  IssuedAccessLink,
  MemberInput,
  MemberList,
  OpenAccessLinkInput,
  OpenedAccessLink,
  OrganisationInput,
  PendingAccessLink,
  RenameAccountInput,
  RevokeAccessLinkInput,
  Server,
  ServerConnected,
  SignedOutOrganisations,
  ServerConnection,
  ServerDone,
  ServerIncompatibility,
  SignOutDeviceInput,
} from "@repo/sdk";

type CoreAccessLink = NonNullable<GetAccessLinkResponseDto["link"]>;

type CoreServerConnection = GetServerResponseDto["connections"][number];

type CoreServerIncompatibility = NonNullable<
  CoreServerConnection["incompatibility"]
>;

export function toGetServerQuery(): GetServerQuery {
  return new GetServerQuery();
}

export function toServer(server: GetServerResponseDto): Server {
  return {
    connections: server.connections.map(toServerConnection),
    shown: server.shown,
  };
}

function toServerConnection(
  connection: CoreServerConnection,
): ServerConnection {
  return {
    orgId: connection.orgId,
    organisation: { name: connection.organisation.name },
    server: {
      origin: connection.server.origin,
      host: connection.server.host,
    },
    account: {
      email: connection.account.email,
      role: connection.account.role,
      name: connection.account.name,
    },
    link: connection.link,
    incompatibility:
      connection.incompatibility === null
        ? null
        : toServerIncompatibility(connection.incompatibility),
    copiesConversations: connection.copiesConversations,
    deletesConversations: connection.deletesConversations,
    membersReadInsights: connection.membersReadInsights,
  };
}

function toServerIncompatibility(
  incompatibility: CoreServerIncompatibility,
): ServerIncompatibility {
  return {
    outdated: incompatibility.outdated,
    version: incompatibility.version,
    neededVersion: incompatibility.neededVersion,
  };
}

export function toConnectServerCommand(
  input: ConnectServerInput,
): ConnectServerCommand {
  return new ConnectServerCommand({
    server: input.server,
    email: input.email,
    password: input.password,
  });
}

export function toServerConnected(connected: {
  orgId: string;
}): ServerConnected {
  return { orgId: connected.orgId };
}

export function toCheckServerCommand(
  input: OrganisationInput,
): CheckServerCommand {
  return new CheckServerCommand({ orgId: input.orgId });
}

export function toListSignedOutOrganisationsQuery(): ListSignedOutOrganisationsQuery {
  return new ListSignedOutOrganisationsQuery();
}

export function toSignedOutOrganisations({
  organisations,
}: ListSignedOutOrganisationsResponseDto): SignedOutOrganisations {
  return {
    organisations: organisations.map(({ orgId, name, origin }) => ({
      orgId,
      name,
      origin,
    })),
  };
}

export function toListDevicesQuery(input: OrganisationInput): ListDevicesQuery {
  return new ListDevicesQuery({ orgId: input.orgId });
}

export function toDeviceList(list: ListDevicesResponseDto): DeviceList {
  return {
    devices: list.devices.map((device) => ({
      id: device.id,
      name: device.name,
      appVersion: device.appVersion,
      signedInAt: device.signedInAt,
      lastActiveAt: device.lastActiveAt,
      current: device.current,
    })),
  };
}

export function toSignOutDeviceCommand(
  input: SignOutDeviceInput,
): SignOutDeviceCommand {
  return new SignOutDeviceCommand({
    orgId: input.orgId,
    deviceId: input.deviceId,
  });
}

export function toServerDone(_done: void): ServerDone {
  return null;
}

export function toOpenAccessLinkCommand(
  input: OpenAccessLinkInput,
): OpenAccessLinkCommand {
  return new OpenAccessLinkCommand({
    kind: input.kind,
    server: input.server,
    token: input.token,
  });
}

export function toOpenedAccessLink(
  opened: Pick<CoreAccessLink, "kind" | "host">,
): OpenedAccessLink {
  return { kind: opened.kind, server: { host: opened.host } };
}

export function toGetAccessLinkQuery(): GetAccessLinkQuery {
  return new GetAccessLinkQuery();
}

export function toPendingAccessLink(
  pending: GetAccessLinkResponseDto,
): PendingAccessLink {
  return {
    link: pending.link === null ? null : toAccessLink(pending.link),
    suggestedName: pending.suggestedName,
  };
}

function toAccessLink(link: CoreAccessLink): AccessLink {
  return {
    kind: link.kind,
    state: link.state,
    organisation:
      link.organisation === null ? null : { name: link.organisation },
    server: { host: link.host, origin: link.origin },
    invitedBy: link.invitedBy,
    email: link.email,
    copiesConversations: link.copiesConversations,
    sendRules:
      link.sendRules?.map(({ kind, rule }) => ({ kind, rule })) ?? null,
  };
}

export function toAcceptAccessLinkCommand(
  input: AcceptAccessLinkInput,
): AcceptAccessLinkCommand {
  return new AcceptAccessLinkCommand({
    email: input.email,
    password: input.password,
    name: input.name,
  });
}

export function toRenameAccountCommand(
  input: RenameAccountInput,
): RenameAccountCommand {
  return new RenameAccountCommand({ orgId: input.orgId, name: input.name });
}

export function toDismissAccessLinkCommand(): DismissAccessLinkCommand {
  return new DismissAccessLinkCommand();
}

export function toListMembersQuery(input: OrganisationInput): ListMembersQuery {
  return new ListMembersQuery({ orgId: input.orgId });
}

export function toMemberList(list: ListMembersResponseDto): MemberList {
  return {
    members: list.members.map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      deviceCount: member.deviceCount,
      you: member.you,
    })),
  };
}

export function toRemoveMemberCommand(input: MemberInput): RemoveMemberCommand {
  return new RemoveMemberCommand({
    orgId: input.orgId,
    memberId: input.memberId,
  });
}

export function toResetMemberPasswordCommand(
  input: MemberInput,
): ResetMemberPasswordCommand {
  return new ResetMemberPasswordCommand({
    orgId: input.orgId,
    memberId: input.memberId,
  });
}

export function toDevicesSignedOut(
  signedOut: RemoveMemberResponseDto,
): DevicesSignedOut {
  return { devicesSignedOut: signedOut.devicesSignedOut };
}

export function toCreateInvitationLinkCommand(
  input: OrganisationInput,
): CreateInvitationLinkCommand {
  return new CreateInvitationLinkCommand({ orgId: input.orgId });
}

export function toCreateResetLinkCommand(
  input: MemberInput,
): CreateResetLinkCommand {
  return new CreateResetLinkCommand({
    orgId: input.orgId,
    memberId: input.memberId,
  });
}

export function toIssuedAccessLink(
  issued: CreateInvitationLinkResponseDto,
): IssuedAccessLink {
  return { id: issued.id, url: issued.url };
}

export function toRevokeAccessLinkCommand(
  input: RevokeAccessLinkInput,
): RevokeAccessLinkCommand {
  return new RevokeAccessLinkCommand({
    orgId: input.orgId,
    linkId: input.linkId,
  });
}
