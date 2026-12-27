import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { Role } from "@repo/server-contract/access";
import { accountSchema } from "@repo/server-contract/account.contract";
import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { describe, expect, it, vi } from "vitest";

import { type Acceptance, AccountsService } from "~/accounts/accounts.service";
import type {
  AccountRepository,
  LinkAcceptance,
} from "~/accounts/database/account.repository";
import type { MemberRepository } from "~/accounts/database/member.repository";
import type { OrganizationRepository } from "~/accounts/database/organization.repository";
import type { ResetLinkRepository } from "~/accounts/database/reset-link.repository";
import type { LinkAggregate } from "~/accounts/domain/link/link.aggregate";
import { MemberEntity } from "~/accounts/domain/member/member.entity";
import type { FirstAdminService } from "~/accounts/first-admin.service";
import type { IssuedLink } from "~/accounts/link-url";
import { MembersService } from "~/accounts/members.service";
import type { AuthService, SessionRequest } from "~/auth/auth.service";
import { PasswordCredential } from "~/auth/password-credential";
import { SessionGrant } from "~/auth/session-grant";
import { toAccount } from "~/rpc/mappers/account.mapper";

const KEPT_ID = "0194f6a2-6c1e-7cc0-8f2a-3b7d9e1c4a55";

class FakeOrganizationRepository {
  public findId(): Promise<string | null> {
    return Promise.resolve("an-id-read-before-startup");
  }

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
    new FakeClock() as unknown as ClockService,
    new CoreConfigService(environment),
    unused as FirstAdminService,
    new FakeMembers() as unknown as MembersService,
    new FakeOrganizationRepository() as unknown as OrganizationRepository,
    unused as ResetLinkRepository,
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

describe("AccountsService.findOrganizationId", () => {
  it("reads the id from the database until startup made sure of it, then keeps it", async () => {
    const accounts = accountsService();

    await expect(accounts.findOrganizationId()).resolves.toBe(
      "an-id-read-before-startup",
    );
    await accounts.ensureOrganization();
    await expect(accounts.findOrganizationId()).resolves.toBe(KEPT_ID);
  });
});

describe("AccountsService.account", () => {
  it("names the organisation to an app of any version, and no plugin repository, on a server still given one", async () => {
    const accounts = accountsService({
      ...SERVER_ENVIRONMENT,
      VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY: "northwind/agent-skills",
    });
    await accounts.ensureOrganization();

    const account = await accounts.account({
      memberId: MEMBER.id,
      sessionId: "device-1",
    });
    const read = accountSchema.parse(
      toAccount(
        {
          ...account,
          member: {
            id: MEMBER.id,
            name: "Marie",
            email: "marie@northwind.dev",
            role: "member",
          },
        },
        DEFAULT_DOCUMENT_SETTINGS,
      ),
    );

    expect(read.organization).toEqual({
      id: KEPT_ID,
      name: "Northwind",
      documents: DEFAULT_DOCUMENT_SETTINGS,
    });
  });
});

const AT = new Date("2026-11-01T10:00:00.000Z");

const DAY_MS = 86_400_000;

const PASSWORD = "correct horse battery";

function memberOf(id: string, role: Role = "member"): MemberEntity {
  return new MemberEntity({
    id,
    props: { name: `Name of ${id}`, email: `${id}@example.com`, role },
    createdAt: AT,
    updatedAt: AT,
  });
}

class FakeLinks {
  public readonly links: LinkAggregate[] = [];

  public readonly accepted: LinkAcceptance[] = [];

  public readonly live = new Set<string>();

  public memberGone = false;

  public saveLink(link: LinkAggregate): Promise<void> {
    this.links.push(link);
    return Promise.resolve();
  }

  public replace(link: LinkAggregate): Promise<boolean> {
    if (this.memberGone) {
      return Promise.resolve(false);
    }
    this.links.push(link);
    return Promise.resolve(true);
  }

  public findLinkByTokenHash(hash: string): Promise<LinkAggregate | null> {
    return Promise.resolve(
      this.links.find(({ tokenHash }) => tokenHash === hash) ?? null,
    );
  }

  public revokeLink({ linkId }: { linkId: string }): Promise<boolean> {
    return Promise.resolve(this.links.some(({ id }) => id === linkId));
  }

  public acceptLink(acceptance: LinkAcceptance): Promise<MemberEntity> {
    this.accepted.push(acceptance);
    return Promise.resolve(memberOf("accepted"));
  }

  public liveSessions({ ids }: { ids: string[] }): Promise<string[]> {
    return Promise.resolve(ids.filter((id) => this.live.has(id)));
  }
}

function linksOf(members: MemberEntity[] = []) {
  const links = new FakeLinks();
  const clock = { at: AT };
  const passwordCredential = vi.fn(() =>
    Promise.resolve(
      new PasswordCredential({ id: "account-1", passwordHash: "hash", at: AT }),
    ),
  );
  const clockService = new ClockService({
    now: () => clock.at,
    timeZone: () => "UTC",
    timer: () => ({ cancel: () => undefined }),
  });
  const rows = {
    find: (id: string) =>
      Promise.resolve(members.find((member) => member.id === id) ?? null),
  };
  const service = new AccountsService(
    links as unknown as AccountRepository,
    {
      passwordCredential,
      grantSession: ({ at, device }: SessionRequest) =>
        Promise.resolve(
          new SessionGrant({ id: "session-1", token: "token-1", at, device }),
        ),
    } as unknown as AuthService,
    clockService,
    new CoreConfigService(SERVER_ENVIRONMENT),
    {} as FirstAdminService,
    new MembersService(
      links as unknown as AccountRepository,
      clockService,
      rows as unknown as MemberRepository,
    ),
    new FakeOrganizationRepository() as unknown as OrganizationRepository,
    links as unknown as ResetLinkRepository,
  );
  return { service, links, clock, members, passwordCredential };
}

function tokenOf({ url }: IssuedLink): string {
  return url.split("/").at(-1) ?? "";
}

function acceptanceOf(
  issued: IssuedLink,
  typed: Partial<Acceptance> = {},
): Acceptance {
  return {
    token: tokenOf(issued),
    email: null,
    name: null,
    password: PASSWORD,
    deviceName: "Mac",
    appVersion: "0.8.0",
    ...typed,
  };
}

describe("AccountsService, the links it issues", () => {
  it("invites under the email in lower case, for the token of the URL only", async () => {
    const { service, links } = linksOf();

    const issued = await service.createInvitation({
      createdBy: "admin",
      email: " Lea@Example.com ",
    });

    expect(issued.url).toMatch(
      /^https:\/\/verdikt\.northwind\.dev\/invite\/[\w-]{43}$/u,
    );
    expect(links.links).toHaveLength(1);
    expect(links.links[0]).toMatchObject({
      id: issued.id,
      kind: "invite",
      role: "member",
      email: "lea@example.com",
      memberId: null,
      createdBy: "admin",
    });
    expect(links.links[0]?.tokenHash).not.toContain(tokenOf(issued));
  });

  it("issues a reset for the member it names, and none for the owner, oneself or a stranger", async () => {
    const { service, links } = linksOf([
      memberOf("owner", "owner"),
      memberOf("admin", "admin"),
      memberOf("lea"),
    ]);

    for (const [memberId, code] of [
      ["owner", "MEMBER.PROTECTED"],
      ["admin", "MEMBER.PROTECTED"],
      ["stranger", "MEMBER.NOT_FOUND"],
    ] as const) {
      await expect(
        service.createReset({ createdBy: "admin", memberId }),
      ).rejects.toMatchObject({ code });
    }
    expect(links.links).toEqual([]);

    const issued = await service.createReset({
      createdBy: "admin",
      memberId: "lea",
    });
    expect(issued.url).toContain("/reset/");
    expect(links.links[0]).toMatchObject({
      kind: "reset",
      memberId: "lea",
      email: "lea@example.com",
      createdBy: "admin",
    });
  });

  it("says a member removed while their reset was issued is not found", async () => {
    const { service, links } = linksOf([memberOf("lea")]);
    links.memberGone = true;

    await expect(
      service.createReset({ createdBy: "admin", memberId: "lea" }),
    ).rejects.toMatchObject({ code: "MEMBER.NOT_FOUND" });
  });

  it("shows who invited and whom while the link is valid, and neither once it expired", async () => {
    const { service, clock } = linksOf([memberOf("admin", "admin")]);
    const issued = await service.createInvitation({
      createdBy: "admin",
      email: "lea@example.com",
    });
    const shown = {
      kind: "invite",
      organizationName: "Northwind",
      serverUrl: "https://verdikt.northwind.dev",
    };

    await expect(service.inspect(tokenOf(issued))).resolves.toEqual({
      ...shown,
      state: "valid",
      invitedBy: "Name of admin",
      email: "lea@example.com",
    });
    clock.at = new Date(AT.getTime() + 7 * DAY_MS);
    await expect(service.inspect(tokenOf(issued))).resolves.toEqual({
      ...shown,
      state: "expired",
      invitedBy: null,
      email: null,
    });
  });

  it("revokes a link it issued", async () => {
    const { service } = linksOf();
    const { id } = await service.createInvitation({
      createdBy: "admin",
      email: null,
    });

    await expect(service.revokeLink(id)).resolves.toBeUndefined();
  });

  it("still shows an invitation whose author was removed, without naming anyone", async () => {
    const { service, members } = linksOf([memberOf("admin", "admin")]);
    const issued = await service.createInvitation({
      createdBy: "admin",
      email: null,
    });
    members.length = 0;

    await expect(service.inspect(tokenOf(issued))).resolves.toMatchObject({
      state: "valid",
      invitedBy: null,
    });
  });

  it.each(["short", "A".repeat(43)])(
    "says a link of token %s, which it never issued, is not found, whatever is asked of it",
    async (token) => {
      const { service, links } = linksOf();
      const missing = { code: "LINK.NOT_FOUND" };
      const issued = { id: token, url: `/${token}`, expiresAt: AT };

      await expect(service.inspect(token)).rejects.toMatchObject(missing);
      await expect(service.accept(acceptanceOf(issued))).rejects.toMatchObject(
        missing,
      );
      await expect(service.revokeLink(token)).rejects.toMatchObject(missing);
      expect(links.accepted).toEqual([]);
    },
  );
});

describe("AccountsService.accept", () => {
  it.each([
    {
      name: "the email of the invitation over the one typed",
      email: "lea@example.com",
      typed: { email: "eve@example.com", name: " Léa " },
      newcomer: { email: "lea@example.com", name: "Léa" },
    },
    {
      name: "the email typed, in lower case, and a name drawn from it",
      email: null,
      typed: { email: " Lea.Martin@Example.com " },
      newcomer: { email: "lea.martin@example.com", name: "Lea Martin" },
    },
  ])("lets a newcomer join under $name", async ({ email, typed, newcomer }) => {
    const { service, links } = linksOf();
    const issued = await service.createInvitation({
      createdBy: "admin",
      email,
    });

    const accepted = await service.accept(acceptanceOf(issued, typed));

    expect(accepted).toMatchObject({
      sessionToken: "token-1",
      expiresAt: new Date(AT.getTime() + 90 * DAY_MS),
      member: { id: "accepted" },
    });
    expect(links.accepted).toHaveLength(1);
    expect(links.accepted[0]).toMatchObject({
      tokenHash: links.links[0]?.tokenHash,
      at: AT,
      admission: { kind: "join", newcomer },
    });
  });

  it("asks for an email before it hashes a password, and keeps the link", async () => {
    const { service, links, passwordCredential } = linksOf();
    const issued = await service.createInvitation({
      createdBy: "admin",
      email: null,
    });

    await expect(service.accept(acceptanceOf(issued))).rejects.toMatchObject({
      code: "MEMBER.EMAIL_REQUIRED",
    });

    expect(passwordCredential).not.toHaveBeenCalled();
    expect(links.accepted).toEqual([]);
  });

  it("resets the password of the link's member, and joins nobody, whatever is typed", async () => {
    const { service, links } = linksOf([memberOf("lea")]);
    const issued = await service.createReset({
      createdBy: "admin",
      memberId: "lea",
    });

    await service.accept(
      acceptanceOf(issued, { email: "eve@example.com", name: "Eve" }),
    );

    expect(links.accepted[0]?.admission).toEqual({ kind: "reset" });
  });

  it("refuses an expired link before it hashes a password", async () => {
    const { service, links, clock, passwordCredential } = linksOf();
    const issued = await service.createInvitation({
      createdBy: "admin",
      email: "lea@example.com",
    });
    clock.at = issued.expiresAt;

    await expect(service.accept(acceptanceOf(issued))).rejects.toMatchObject({
      code: "LINK.EXPIRED",
    });

    expect(passwordCredential).not.toHaveBeenCalled();
    expect(links.accepted).toEqual([]);
  });
});

describe("AccountsService.signedInDevices", () => {
  it("answers the devices still signed in among those asked", async () => {
    const { service, links } = linksOf();
    links.live.add("device-1");
    links.live.add("device-3");

    await expect(
      service.signedInDevices(["device-1", "device-2"]),
    ).resolves.toEqual(new Set(["device-1"]));
  });
});

describe("AccountsService.account, of a member removed during the call", () => {
  it("fails rather than answer an account of nobody", async () => {
    const { service } = linksOf();
    await service.ensureOrganization();

    await expect(
      service.account({ memberId: "gone", sessionId: "device-1" }),
    ).rejects.toThrow("the member of a live session is gone");
  });
});
