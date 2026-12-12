import type { ServerIdentity } from "@repo/core/modules/server/domain/server/server.types";
import type { Account } from "@repo/server-contract/account.contract";
import { documentSettingsOf } from "@repo/server-contract/document-path";

export function serverIdentityOf(account: Account): ServerIdentity {
  return {
    organisation: account.organization.name,
    organisationId: account.organization.id ?? null,
    pluginRepository: account.organization.pluginRepository?.trim() || null,
    memberId: account.member.id,
    email: account.member.email,
    role: account.member.role,
    documents:
      account.organization.documents === undefined
        ? null
        : documentSettingsOf(account.organization.documents),
  };
}
