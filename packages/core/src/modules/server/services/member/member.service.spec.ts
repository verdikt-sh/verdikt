import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { ACCOUNT_NAME_PORT } from "@repo/core/modules/server/adapters/account-name/account-name.port";
import { FakeAccountNameAdapter } from "@repo/core/modules/server/adapters/account-name/fake-account-name.adapter";
import { DEVICE_NAME_PORT } from "@repo/core/modules/server/adapters/device-name/device-name.port";
import { FakeDeviceNameAdapter } from "@repo/core/modules/server/adapters/device-name/fake-device-name.adapter";
import { FAKE_ORGANISATION_ID } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import {
  ServerMemberGoneException,
  ServerNotAllowedException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = FAKE_ORGANISATION_ID;

const SERVER = "https://verdikt.northwind.dev";

const MEMBERS = [
  {
    id: "marie",
    name: "Marie Dubois",
    email: "marie@northwind.dev",
    role: "owner",
    deviceCount: 2,
  },
  {
    id: "lea",
    name: "Léa Moreau",
    email: "lea@northwind.dev",
    role: "admin",
    deviceCount: 1,
  },
  {
    id: "alex",
    name: "Alex Martin",
    email: "alex@northwind.dev",
    role: "admin",
    deviceCount: 2,
  },
  {
    id: "thomas",
    name: "Thomas Petit",
    email: "thomas@northwind.dev",
    role: "member",
    deviceCount: 2,
  },
] as const;

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "admin" },
  ],
  members: [...MEMBERS],
  issues: { invitation: "k7Qm2x9RtVbA4nLp", reset: "Zp4cW8sJ1uYd6HqE" },
};

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

describe("MemberService", () => {
  let directory: string;
  let scriptFile: string;
  let module: TestingModule;
  let members: MemberService;
  let server: ServerService;

  async function script(changes: Partial<FakeServerScriptInput> = {}) {
    await writeFile(scriptFile, JSON.stringify({ ...SCRIPT, ...changes }));
  }

  async function connect(): Promise<void> {
    await server.connect({
      server: SERVER,
      email: "alex@northwind.dev",
      password: "correct-horse",
    });
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-"));
    scriptFile = join(directory, "test-server.json");
    await script();
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      env: {
        VERDIKT_HOST_ADAPTERS: "native",
        VERDIKT_APP_VERSION: "0.1.0",
        VERDIKT_DB_PATH: join(directory, "app.db"),
      },
      imports: [
        CqrsModule.forRoot(),
        CoreSecretStoreModule.forRoot({ cipher: OPEN }),
        CoreServerModule.forRoot({ scriptFile }),
      ],
      overrides: [
        { provide: DEVICE_NAME_PORT, useValue: new FakeDeviceNameAdapter() },
        { provide: ACCOUNT_NAME_PORT, useValue: new FakeAccountNameAdapter() },
      ],
    }));
    await module.init();
    members = module.get(MemberService);
    server = module.get(ServerService);
  });

  afterEach(async () => {
    await module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("says the session ended while the app is solo", async () => {
    await expect(members.list(ORG)).rejects.toThrow(
      ServerSessionEndedException,
    );
  });

  it("lists the members in the server's order, and says which one is you", async () => {
    await connect();

    await expect(members.list(ORG)).resolves.toEqual(
      MEMBERS.map((member) => ({ ...member, you: member.id === "alex" })),
    );
    expect((await server.connection(ORG))?.link).toBe("reachable");
  });

  it("says a role that may no longer manage members is not allowed, and the server stays reachable", async () => {
    await connect();
    await script({
      accounts: [
        {
          email: "alex@northwind.dev",
          password: "correct-horse",
          role: "member",
        },
      ],
    });

    await expect(members.list(ORG)).rejects.toThrow(ServerNotAllowedException);
    await expect(members.createInvitationLink(ORG)).rejects.toThrow(
      ServerNotAllowedException,
    );
    expect((await server.connection(ORG))?.link).toBe("reachable");
  });

  it("removes a member and says how many devices were signed out, then says they are gone", async () => {
    await connect();

    await expect(
      members.remove({ orgId: ORG, memberId: "thomas" }),
    ).resolves.toEqual({
      devicesSignedOut: 2,
    });
    await expect(
      members.remove({ orgId: ORG, memberId: "thomas" }),
    ).rejects.toThrow(ServerMemberGoneException);
    await expect(
      members.resetPassword({ orgId: ORG, memberId: "thomas" }),
    ).rejects.toThrow(ServerMemberGoneException);
    await expect(
      members.createResetLink({ orgId: ORG, memberId: "thomas" }),
    ).rejects.toThrow(ServerMemberGoneException);
    expect((await server.connection(ORG))?.link).toBe("reachable");
  });

  it("is not allowed to act on the owner", async () => {
    await connect();

    await expect(
      members.remove({ orgId: ORG, memberId: "marie" }),
    ).rejects.toThrow(ServerNotAllowedException);
    await expect(
      members.resetPassword({ orgId: ORG, memberId: "marie" }),
    ).rejects.toThrow(ServerNotAllowedException);
  });

  it("resets a member's password, which signs out their devices", async () => {
    await connect();

    await expect(
      members.resetPassword({ orgId: ORG, memberId: "thomas" }),
    ).resolves.toEqual({
      devicesSignedOut: 2,
    });
  });

  it("issues an invitation and a reset link", async () => {
    await connect();

    await expect(members.createInvitationLink(ORG)).resolves.toEqual({
      id: "invitation-1",
      url: `${SERVER}/invite/k7Qm2x9RtVbA4nLp`,
    });
    await expect(
      members.createResetLink({ orgId: ORG, memberId: "thomas" }),
    ).resolves.toEqual({
      id: "reset-2",
      url: `${SERVER}/reset/Zp4cW8sJ1uYd6HqE`,
    });
  });

  it("revokes an issued link, and takes a link it does not know as revoked", async () => {
    await connect();
    const { id } = await members.createInvitationLink(ORG);

    await expect(
      members.revokeAccessLink({ orgId: ORG, linkId: id }),
    ).resolves.toBeUndefined();
    await expect(
      members.revokeAccessLink({ orgId: ORG, linkId: id }),
    ).resolves.toBeUndefined();
    await expect(
      members.revokeAccessLink({ orgId: ORG, linkId: "unknown" }),
    ).resolves.toBeUndefined();
  });

  it("says the server is unreachable or busy", async () => {
    await connect();
    await script({ answers: "busy" });
    await expect(members.list(ORG)).rejects.toThrow(
      ServerTooManyAttemptsException,
    );

    await script({ answers: "unreachable" });
    await expect(
      members.remove({ orgId: ORG, memberId: "thomas" }),
    ).rejects.toThrow(ServerUnreachableException);
    expect((await server.connection(ORG))?.link).toBe("unreachable");
  });
});
