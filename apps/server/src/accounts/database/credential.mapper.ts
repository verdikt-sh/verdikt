import type { AuthAccountTable } from "@repo/db/postgres/tables/auth-account.table";
import type { AuthSessionTable } from "@repo/db/postgres/tables/auth-session.table";
import type { Insertable, Updateable } from "kysely";

import { CREDENTIAL_PROVIDER_ID } from "~/auth/auth.constants";
import type { PasswordCredential } from "~/auth/password-credential";
import type { SessionGrant } from "~/auth/session-grant";

export interface SessionHolder {
  id: string;
  credentialVersion: number;
}

export class CredentialMapper {
  public toAccount(
    credential: PasswordCredential,
    memberId: string,
  ): Insertable<AuthAccountTable> {
    return {
      id: credential.id,
      account_id: memberId,
      provider_id: CREDENTIAL_PROVIDER_ID,
      user_id: memberId,
      password: credential.passwordHash,
      created_at: credential.at,
      updated_at: credential.at,
    };
  }

  public toNewPassword(
    credential: PasswordCredential,
  ): Updateable<AuthAccountTable> {
    return { password: credential.passwordHash, updated_at: credential.at };
  }

  public toRemovedPassword(at: Date): Updateable<AuthAccountTable> {
    return { password: null, updated_at: at };
  }

  public toSession(
    session: SessionGrant,
    member: SessionHolder,
  ): Insertable<AuthSessionTable> {
    return {
      id: session.id,
      token: session.token,
      expires_at: session.expiresAt,
      created_at: session.at,
      updated_at: session.at,
      user_id: member.id,
      device_name: session.device.deviceName,
      app_version: session.device.appVersion,
      credential_version: member.credentialVersion,
    };
  }
}
