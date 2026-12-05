import type { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { describe, expect, it } from "vitest";

import { AccountsService } from "~/accounts/accounts.service";
import type { AccountRepository } from "~/accounts/database/account.repository";
import type { OrganizationRepository } from "~/accounts/database/organization.repository";
import type { FirstAdminService } from "~/accounts/first-admin.service";
import type { MembersService } from "~/accounts/members.service";
import type { AuthService } from "~/auth/auth.service";

const KEPT_ID = "0194f6a2-6c1e-7cc0-8f2a-3b7d9e1c4a55";

class FakeOrganizationRepository {
  public ensureId(): Promise<string> {
    return Promise.resolve(KEPT_ID);
  }
}

class FakeClock {
  public now(): Date {
    return new Date("2026-11-01T10:00:00.000Z");
  }
}

const MEMBER = { id: "member-1" };

class FakeMembers {
  public find(): Promise<typeof MEMBER> {
    return Promise.resolve(MEMBER);
  }
}

const SERVER_ENVIRONMENT = {
  VERDIKT_PUBLIC_URL: "https://verdikt.northwind.dev",
  VERDIKT_ORGANIZATION_NAME: "Northwind",
};

function accountsService(
  environment: Record<string, unknown> = SERVER_ENVIRONMENT,
): AccountsService {
  const unused = {};
  return new AccountsService(
    unused as AccountRepository,
    unused as AuthService,
    new FakeClock() as ClockService,
    new CoreConfigService(environment),
    unused as FirstAdminService,
    new FakeMembers() as unknown as MembersService,
    new FakeOrganizationRepository() as unknown as OrganizationRepository,
  );
}

describe("AccountsService.organizationId", () => {
  it("refuses to answer before startup made sure the organization has an id", () => {
    expect(() => accountsService().organizationId()).toThrow(
      "the organization id is read before startup minted it",
    );
  });

  it("answers the id the database keeps once startup made sure of it", async () => {
    const accounts = accountsService();

    await accounts.ensureOrganization();

    expect(accounts.organizationId()).toBe(KEPT_ID);
  });
});

describe("AccountsService.account", () => {
  const viewer = { memberId: MEMBER.id, sessionId: "device-1" };

  it("publishes no organisation plugin repository when the server sets none", async () => {
    const accounts = accountsService();
    await accounts.ensureOrganization();

    expect(await accounts.account(viewer)).toMatchObject({
      organizationName: "Northwind",
      pluginRepository: null,
    });
  });

  it("publishes the organisation plugin repository the server sets", async () => {
    const accounts = accountsService({
      ...SERVER_ENVIRONMENT,
      VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY: "northwind/agent-skills",
    });
    await accounts.ensureOrganization();

    expect(await accounts.account(viewer)).toMatchObject({
      organizationName: "Northwind",
      pluginRepository: "northwind/agent-skills",
    });
  });
});
