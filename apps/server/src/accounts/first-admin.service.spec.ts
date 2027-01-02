import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { DatabaseService } from "@repo/core/modules/database/database.service";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountRepositoryPort } from "~/accounts/database/account.repository.port";
import { LinkTokenVO } from "~/accounts/domain/link/link-token.vo";
import { LinkAggregate } from "~/accounts/domain/link/link.aggregate";
import { FirstAdminService } from "~/accounts/first-admin.service";

const HOUR_MS = 3_600_000;

const STARTED = new Date("2026-11-14T10:00:00.000Z");

const URL_START = "https://verdikt.northwind.dev/invite/";

class FakeAccounts {
  public owner = false;

  public open: LinkAggregate | null = null;

  public raced = false;

  public ownerExists = vi.fn(() => Promise.resolve(this.owner));

  public findOpenFirstAdminLink(): Promise<LinkAggregate | null> {
    return Promise.resolve(this.open);
  }

  public replaceFirstAdminLink(link: LinkAggregate): Promise<boolean> {
    if (!this.raced) {
      this.open = link;
    }
    return Promise.resolve(!this.raced);
  }
}

let accounts: FakeAccounts;
let pending: string[];
let migrated: boolean;
let logged: string[];
let service: FirstAdminService;

beforeEach(() => {
  vi.useFakeTimers({ now: STARTED });
  accounts = new FakeAccounts();
  pending = [];
  migrated = true;
  logged = [];
  service = new FirstAdminService(
    accounts as unknown as AccountRepositoryPort,
    new CoreConfigService({
      VERDIKT_PUBLIC_URL: "https://verdikt.northwind.dev",
      VERDIKT_ORGANIZATION_NAME: "Northwind",
    }),
    {
      pendingMigrations: () => Promise.resolve(pending),
      isMigrated: () => migrated,
    } as unknown as DatabaseService,
    new ClockService({
      now: () => new Date(),
      elapsed: () => 0,
      timeZone: () => "UTC",
      timer: () => ({ cancel: () => undefined }),
    }),
    {
      info: (message: string) => {
        logged.push(message);
      },
    } as unknown as LoggingService,
  );
});

afterEach(() => {
  vi.useRealTimers();
});

function tokenIn(url: string): LinkTokenVO {
  return new LinkTokenVO({ value: url.slice(URL_START.length) });
}

function loggedUrl(): string {
  return /https:\S+/u.exec(logged.join("\n"))?.[0] ?? "";
}

describe("FirstAdminService.ensureLink", () => {
  it("logs a link that makes an owner, and whose token the kept link answers to", async () => {
    await service.ensureLink();

    expect(accounts.open).toMatchObject({
      kind: "first-admin",
      role: "owner",
      email: null,
      memberId: null,
      createdBy: null,
      createdAt: STARTED,
    });
    expect(loggedUrl()).toMatch(URL_START);
    expect(tokenIn(loggedUrl()).hash()).toBe(accounts.open?.tokenHash);
  });

  it("keeps a link still valid at the next start, and never logs its token again", async () => {
    await service.ensureLink();
    const issued = accounts.open;
    logged = [];
    vi.advanceTimersByTime(24 * HOUR_MS - 1);

    await service.ensureLink();

    expect(accounts.open).toBe(issued);
    expect(logged).toHaveLength(1);
    expect(loggedUrl()).toBe("");
  });

  it("issues another link once the first one expired", async () => {
    await service.ensureLink();
    const issued = accounts.open;
    vi.advanceTimersByTime(24 * HOUR_MS);

    await service.ensureLink();

    expect(accounts.open?.id).not.toBe(issued?.id);
  });

  it("issues and logs nothing once the server has an owner", async () => {
    accounts.owner = true;

    await service.ensureLink();

    expect(accounts.open).toBeNull();
    expect(logged).toEqual([]);
  });

  it("logs no link when another server issued it first", async () => {
    accounts.raced = true;

    await service.ensureLink();

    expect(logged).toEqual(["Another server issued the first admin link"]);
  });
});

describe("FirstAdminService.reissue", () => {
  it("replaces a link still valid, and gives the new one without logging its token", async () => {
    await service.ensureLink();
    const first = accounts.open;
    logged = [];

    const { issued, refusal } = await service.reissue();

    expect(refusal).toBeNull();
    expect(accounts.open?.id).not.toBe(first?.id);
    expect(tokenIn(issued?.url ?? "").hash()).toBe(accounts.open?.tokenHash);
    expect(logged).toHaveLength(1);
    expect(loggedUrl()).toBe("");
  });

  it.each([
    {
      name: "migrations are pending",
      given: () => pending.push("0002"),
      why: /migrations/u,
    },
    {
      name: "an owner exists",
      given: () => (accounts.owner = true),
      why: /already has an owner/u,
    },
    {
      name: "another server raced it",
      given: () => (accounts.raced = true),
      why: /same moment/u,
    },
  ])("issues nothing, and says why, when $name", async ({ given, why }) => {
    given();

    await expect(service.reissue()).resolves.toEqual({
      issued: null,
      refusal: expect.stringMatching(why),
    });
    expect(accounts.open).toBeNull();
    expect(logged).toEqual([]);
  });

  it("does not ask the accounts before the database has their tables", async () => {
    pending.push("0002");

    await service.reissue();

    expect(accounts.ownerExists).not.toHaveBeenCalled();
  });
});

describe("FirstAdminService.state", () => {
  it.each([
    [true, "claimed"],
    [false, "awaited"],
  ])("with an owner: %s, says the first admin is %s", async (owner, state) => {
    accounts.owner = owner;

    await expect(service.state()).resolves.toBe(state);
  });

  it("knows nothing before the migrations, without asking the database", async () => {
    migrated = false;

    await expect(service.state()).resolves.toBeNull();
    expect(accounts.ownerExists).not.toHaveBeenCalled();
  });

  it("knows nothing when the database fails", async () => {
    accounts.ownerExists.mockRejectedValueOnce(new Error("connection lost"));

    await expect(service.state()).resolves.toBeNull();
  });
});
