import type {
  AcceptedLink,
  InspectedLink,
  IssuedLink,
} from "@repo/server-contract/links.contract";

import type { Viewer } from "~/access/viewer";
import { AcceptLinkCommand } from "~/accounts/commands/accept-link/accept-link.command";
import type { AcceptLinkResponseDto } from "~/accounts/commands/accept-link/accept-link.response.dto";
import { CreateInvitationCommand } from "~/accounts/commands/create-invitation/create-invitation.command";
import type { CreateInvitationResponseDto } from "~/accounts/commands/create-invitation/create-invitation.response.dto";
import { CreateResetCommand } from "~/accounts/commands/create-reset/create-reset.command";
import type { CreateResetResponseDto } from "~/accounts/commands/create-reset/create-reset.response.dto";
import { RevokeLinkCommand } from "~/accounts/commands/revoke-link/revoke-link.command";
import { InspectLinkQuery } from "~/accounts/queries/inspect-link/inspect-link.query";
import type { InspectLinkResponseDto } from "~/accounts/queries/inspect-link/inspect-link.response.dto";
import type { GetSendRulesResponseDto } from "~/sending/queries/get-send-rules/get-send-rules.response.dto";

export function toCreateInvitationCommand(
  input: { email?: string | undefined },
  viewer: Viewer,
): CreateInvitationCommand {
  return new CreateInvitationCommand({
    createdBy: viewer.memberId,
    email: input.email ?? null,
  });
}

export function toCreateResetCommand(
  input: { memberId: string },
  viewer: Viewer,
): CreateResetCommand {
  return new CreateResetCommand({
    createdBy: viewer.memberId,
    memberId: input.memberId,
  });
}

export function toRevokeLinkCommand(input: {
  linkId: string;
}): RevokeLinkCommand {
  return new RevokeLinkCommand({ linkId: input.linkId });
}

export function toRevoked(): Record<string, never> {
  return {};
}

export function toIssuedLink(
  link: CreateInvitationResponseDto | CreateResetResponseDto,
): IssuedLink {
  return {
    id: link.id,
    url: link.url,
    expiresAt: link.expiresAt.toISOString(),
  };
}

export function toInspectLinkQuery(input: { token: string }): InspectLinkQuery {
  return new InspectLinkQuery(input.token);
}

export function toInspectedLink(
  link: InspectLinkResponseDto,
  { rules }: GetSendRulesResponseDto,
): InspectedLink {
  return {
    kind: link.kind,
    state: link.state,
    organization: { name: link.organizationName },
    server: { url: link.serverUrl },
    invitedBy: link.invitedBy,
    email: link.email,
    ...(link.state === "valid" ? { sendRules: rules } : {}),
  };
}

export function toAcceptLinkCommand(input: {
  token: string;
  email?: string | undefined;
  name?: string | undefined;
  password: string;
  deviceName: string;
  appVersion: string;
}): AcceptLinkCommand {
  return new AcceptLinkCommand({
    token: input.token,
    email: input.email ?? null,
    name: input.name ?? null,
    password: input.password,
    deviceName: input.deviceName,
    appVersion: input.appVersion,
  });
}

export function toAcceptedLink(accepted: AcceptLinkResponseDto): AcceptedLink {
  return {
    sessionToken: accepted.sessionToken,
    expiresAt: accepted.expiresAt.toISOString(),
    member: accepted.member,
  };
}
