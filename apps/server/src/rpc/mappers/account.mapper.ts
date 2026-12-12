import type { Account, Member } from "@repo/server-contract/account.contract";
import type { DocumentSettings } from "@repo/server-contract/document-path";

import type { Viewer } from "~/access/viewer";
import { RenameMemberCommand } from "~/accounts/commands/rename-member/rename-member.command";
import type { RenameMemberResponseDto } from "~/accounts/commands/rename-member/rename-member.response.dto";
import { GetAccountQuery } from "~/accounts/queries/get-account/get-account.query";
import type { GetAccountResponseDto } from "~/accounts/queries/get-account/get-account.response.dto";

export function toGetAccountQuery(viewer: Viewer): GetAccountQuery {
  return new GetAccountQuery({
    memberId: viewer.memberId,
    sessionId: viewer.sessionId,
  });
}

export function toAccount(
  account: GetAccountResponseDto,
  documents: DocumentSettings,
): Account {
  return {
    member: account.member,
    organization: {
      id: account.organizationId,
      name: account.organizationName,
      ...(account.pluginRepository === null
        ? {}
        : { pluginRepository: account.pluginRepository }),
      documents: {
        keptKinds: [...documents.keptKinds],
        maxBytes: documents.maxBytes,
      },
    },
    server: { url: account.serverUrl },
    deviceId: account.deviceId,
  };
}

export function toRenameMemberCommand(
  input: { name: string },
  viewer: Viewer,
): RenameMemberCommand {
  return new RenameMemberCommand({
    memberId: viewer.memberId,
    name: input.name,
  });
}

export function toRenamedMember(member: RenameMemberResponseDto): Member {
  return member;
}
