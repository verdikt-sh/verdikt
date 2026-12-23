import { DEVICE_NAME_HEADER } from "@repo/server-contract/sign-in";
import { describe, expect, it } from "vitest";

import { CREDENTIAL_VERSION_HEADER } from "~/auth/auth.constants";
import { SessionStamp } from "~/auth/session-stamp";

describe("SessionStamp", () => {
  const stamp = new SessionStamp();

  it("captures the credential version of the member who signs in, before the password is checked", () => {
    expect(
      stamp
        .captured({ id: "member-1", credentialVersion: 3 })
        .get(CREDENTIAL_VERSION_HEADER),
    ).toBe("3");
  });

  it("captures an empty version when no member holds the email", () => {
    expect(stamp.captured(null).get(CREDENTIAL_VERSION_HEADER)).toBe("");
  });

  it("refuses to capture a member without a credential version", () => {
    expect(() => stamp.captured({ id: "member-1" })).toThrow(
      "the member who signs in has no credential version",
    );
  });

  it("marks a new session with its device and the version captured when the sign-in began", () => {
    expect(
      stamp.of(
        new Headers({
          [DEVICE_NAME_HEADER]: "Mac",
          [CREDENTIAL_VERSION_HEADER]: "3",
        }),
      ),
    ).toEqual({ deviceName: "Mac", appVersion: null, credentialVersion: 3 });
  });

  it.each([
    ["no captured version", new Headers()],
    [
      "an empty captured version",
      new Headers({ [CREDENTIAL_VERSION_HEADER]: "" }),
    ],
    [
      "a captured version that is not a number",
      new Headers({ [CREDENTIAL_VERSION_HEADER]: "two" }),
    ],
    [
      "a captured version that only starts as a number",
      new Headers({ [CREDENTIAL_VERSION_HEADER]: "3, 4" }),
    ],
    [
      "a captured version that only ends as a number",
      new Headers({ [CREDENTIAL_VERSION_HEADER]: "-3" }),
    ],
    ["no request headers", null],
  ])("opens no session for %s", (_name, headers) => {
    expect(stamp.of(headers)).toBeNull();
  });
});
