import { describe, expect, it } from "vitest";

import { CredentialMapper } from "~/accounts/database/credential.mapper";
import { SessionGrant } from "~/auth/session-grant";

const AT = new Date("2026-11-14T10:00:00.000Z");
const CREDENTIAL = { id: "account-1", passwordHash: "salt:hash", at: AT };

describe("CredentialMapper", () => {
  const mapper = new CredentialMapper();

  it("writes the account row Better Auth reads a password from", () => {
    expect(mapper.toAccount(CREDENTIAL, "member-1")).toEqual({
      id: "account-1",
      account_id: "member-1",
      provider_id: "credential",
      user_id: "member-1",
      password: "salt:hash",
      created_at: AT,
      updated_at: AT,
    });
  });

  it("changes nothing but the password and its date", () => {
    expect(mapper.toNewPassword(CREDENTIAL)).toEqual({
      password: "salt:hash",
      updated_at: AT,
    });
    expect(mapper.toRemovedPassword(AT)).toEqual({
      password: null,
      updated_at: AT,
    });
  });

  it("writes the session row of its member, with the member's credential version", () => {
    const grant = new SessionGrant({
      id: "session-1",
      token: "t".repeat(32),
      at: AT,
      device: { deviceName: "Mac", appVersion: "0.1.0" },
    });

    expect(
      mapper.toSession(grant, { id: "member-1", credentialVersion: 2 }),
    ).toEqual({
      id: "session-1",
      token: "t".repeat(32),
      expires_at: new Date("2027-02-12T10:00:00.000Z"),
      created_at: AT,
      updated_at: AT,
      user_id: "member-1",
      device_name: "Mac",
      app_version: "0.1.0",
      credential_version: 2,
    });
  });
});
