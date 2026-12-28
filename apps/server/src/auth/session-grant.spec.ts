import { describe, expect, it } from "vitest";

import { SessionGrant } from "~/auth/session-grant";

describe("SessionGrant", () => {
  it("lasts ninety days, like a session Better Auth opens", () => {
    const grant = new SessionGrant({
      id: "session-1",
      token: "t".repeat(32),
      at: new Date("2026-11-14T10:00:00.000Z"),
      device: { deviceName: "Mac", appVersion: "0.1.0" },
    });

    expect(grant.expiresAt.toISOString()).toBe("2027-02-12T10:00:00.000Z");
  });
});
