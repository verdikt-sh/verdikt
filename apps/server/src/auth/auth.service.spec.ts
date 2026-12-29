import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  FakeClockAdapter,
  FakeLoggerAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { describe, expect, it } from "vitest";

import type { OpenSession } from "~/auth/adapters/authentication/authentication.port";
import { InMemoryAuthenticationAdapter } from "~/auth/adapters/authentication/in-memory-authentication.adapter";
import { AuthService } from "~/auth/auth.service";
import type { AuthSecretRepositoryPort } from "~/auth/database/auth-secret.repository.port";
import { RolePermissions } from "~/auth/role-permissions";

const NOW = new Date("2026-11-14T10:00:00.000Z");

const PUBLIC_URL = "https://verdikt.example.com";

const SESSION: OpenSession = {
  id: "session-1",
  token: "t".repeat(32),
  credentialVersion: 3,
  member: { id: "member-1", role: "admin", credentialVersion: 3 },
};

class InMemoryAuthSecretRepository implements AuthSecretRepositoryPort {
  public readonly asked: { value: string; at: Date }[] = [];

  public kept: string | null = null;

  public ensure(candidate: { value: string; at: Date }): Promise<string> {
    this.asked.push(candidate);
    this.kept ??= candidate.value;
    return Promise.resolve(this.kept);
  }
}

function serviceOf(): {
  authentication: InMemoryAuthenticationAdapter;
  logger: FakeLoggerAdapter;
  secrets: InMemoryAuthSecretRepository;
  service: AuthService;
} {
  const authentication = new InMemoryAuthenticationAdapter();
  const logger = new FakeLoggerAdapter();
  const secrets = new InMemoryAuthSecretRepository();
  return {
    authentication,
    logger,
    secrets,
    service: new AuthService(
      authentication,
      secrets,
      new CoreConfigService({ VERDIKT_PUBLIC_URL: PUBLIC_URL }),
      new ClockService(new FakeClockAdapter(NOW)),
      new LoggingService(logger),
    ),
  };
}

function bearing(token: string): Headers {
  return new Headers({ authorization: `Bearer ${token}` });
}

describe("AuthService.start", () => {
  it("creates the secret once and signs in with it", async () => {
    const { authentication, secrets, service } = serviceOf();

    await service.start();

    expect(secrets.asked).toHaveLength(1);
    expect(secrets.asked[0]?.at).toEqual(NOW);
    expect(secrets.asked[0]?.value).toMatch(/^[\w-]{43}$/u);
    expect(authentication.starts).toHaveLength(1);
    expect(authentication.starts[0]).toMatchObject({
      secret: secrets.kept,
      publicUrl: PUBLIC_URL,
    });
  });

  it("takes the secret already kept over the one it proposes", async () => {
    const { authentication, secrets, service } = serviceOf();
    secrets.kept = "the-secret-of-an-earlier-start";

    await service.start();

    expect(authentication.starts[0]?.secret).toBe(
      "the-secret-of-an-earlier-start",
    );
  });

  it("logs what the sign-in reports at its level", async () => {
    const { authentication, logger, service } = serviceOf();
    await service.start();

    authentication.starts[0]?.log("warn", "a table is missing");

    expect(logger.messages("warn")).toEqual(["auth: a table is missing"]);
  });
});

describe("AuthService.resolveViewer", () => {
  it("answers no one without an authorization header, even before the start", async () => {
    const { service } = serviceOf();

    await expect(
      service.resolveViewer(new Headers({ cookie: "session=stolen" })),
    ).resolves.toBeNull();
  });

  it("answers no one for a session it does not know", async () => {
    const { service } = serviceOf();
    await service.start();

    await expect(
      service.resolveViewer(bearing(SESSION.token)),
    ).resolves.toBeNull();
  });

  it("answers the member of a session, with the permissions of their role", async () => {
    const { authentication, service } = serviceOf();
    await service.start();
    authentication.open(SESSION);

    await expect(
      service.resolveViewer(bearing(SESSION.token)),
    ).resolves.toEqual({
      memberId: "member-1",
      role: "admin",
      sessionId: "session-1",
      permissions: new RolePermissions().of("admin"),
    });
  });

  it("ends a session opened before the member's credential changed, and answers no one", async () => {
    const { authentication, service } = serviceOf();
    await service.start();
    authentication.open({ ...SESSION, credentialVersion: 2 });

    await expect(
      service.resolveViewer(bearing(SESSION.token)),
    ).resolves.toBeNull();
    await expect(
      authentication.findSession(`Bearer ${SESSION.token}`),
    ).resolves.toBeNull();
  });
});

describe("AuthService, for an accepted link", () => {
  it("hashes the password of a new credential", async () => {
    const { service } = serviceOf();
    await service.start();

    const credential = await service.passwordCredential({
      password: "correct horse battery",
      at: NOW,
    });

    expect(credential.at).toBe(NOW);
    expect(credential.passwordHash).not.toContain("correct horse battery");
  });

  it("grants a session with a token of its own and the device it is for", async () => {
    const { service } = serviceOf();
    await service.start();

    const grant = await service.grantSession({
      at: NOW,
      device: { deviceName: " Mac ", appVersion: "0.1.0" },
    });

    expect(grant.token).toHaveLength(32);
    expect(grant.device).toEqual({ deviceName: "Mac", appVersion: "0.1.0" });
  });
});
