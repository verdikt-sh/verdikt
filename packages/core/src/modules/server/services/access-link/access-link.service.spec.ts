import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import type { SecretCipher } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { ACCOUNT_NAME_PORT } from "@repo/core/modules/server/adapters/account-name/account-name.port";
import { FakeAccountNameAdapter } from "@repo/core/modules/server/adapters/account-name/fake-account-name.adapter";
import { DEVICE_NAME_PORT } from "@repo/core/modules/server/adapters/device-name/device-name.port";
import { FakeDeviceNameAdapter } from "@repo/core/modules/server/adapters/device-name/fake-device-name.adapter";
import { FakeServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/fake-server-api.adapter";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import {
  type AcceptAccessLinkInput,
  SERVER_API_PORT,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerAccessLinkSpentException,
  ServerAppTooOldException,
  ServerEmailRequiredException,
  ServerEmailTakenException,
  ServerKeychainUnavailableException,
  ServerOtherMemberException,
  ServerSignInFailedException,
  ServerTooManyAttemptsException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { AccessLinkService } from "@repo/core/modules/server/services/access-link/access-link.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { CONVERSATIONS_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SERVER = "https://verdikt.northwind.dev";

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "admin" },
  ],
  devices: [],
  session: "valid",
  links: [
    {
      token: "invitation",
      kind: "invitation",
      state: "valid",
      invitedBy: "Léa Moreau",
      email: null,
    },
    {
      token: "named-invitation",
      kind: "invitation",
      state: "valid",
      invitedBy: "Léa Moreau",
      email: "ines@northwind.dev",
    },
    {
      token: "reset",
      kind: "reset",
      state: "valid",
      invitedBy: "Léa Moreau",
      email: "alex@northwind.dev",
    },
    {
      token: "expired",
      kind: "invitation",
      state: "expired",
      invitedBy: "Léa Moreau",
      email: null,
    },
  ],
};

const PASSWORD = "staple-battery-horse";

class StubCipher implements SecretCipher {
  public answers = true;

  public encrypt(plain: string): Promise<string | null> {
    return Promise.resolve(
      this.answers ? Buffer.from(plain).toString("base64") : null,
    );
  }

  public decrypt(cipher: string): Promise<string | null> {
    return Promise.resolve(
      this.answers ? Buffer.from(cipher, "base64").toString() : null,
    );
  }
}

class CountingServer extends FakeServerApiAdapter {
  public inspections = 0;

  public override inspectAccessLink(origin: string, token: string) {
    this.inspections += 1;
    return super.inspectAccessLink(origin, token);
  }
}

async function sessionNow(server: ServerService): Promise<unknown> {
  return (await server.connections())[0]?.session ?? null;
}

describe("AccessLinkService", () => {
  let directory: string;
  let scriptFile: string;
  let cipher: StubCipher;
  let api: CountingServer;
  let module: TestingModule;
  let links: AccessLinkService;
  let server: ServerService;
  let accountName: FakeAccountNameAdapter;

  async function script(changes: Partial<FakeServerScriptInput> = {}) {
    await writeFile(scriptFile, JSON.stringify({ ...SCRIPT, ...changes }));
  }

  function open(token: string, kind: "join" | "reset" = "join"): void {
    links.open({ kind, server: SERVER, token });
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-access-link-"));
    scriptFile = join(directory, "test-server.json");
    await script();
    cipher = new StubCipher();
    api = new CountingServer(scriptFile);
    accountName = new FakeAccountNameAdapter("Sam Rivera");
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
        CoreSecretStoreModule.forRoot({ cipher }),
        CoreServerModule.forRoot({ scriptFile }),
      ],
      overrides: [
        { provide: SERVER_API_PORT, useValue: api },
        { provide: DEVICE_NAME_PORT, useValue: new FakeDeviceNameAdapter() },
        {
          provide: ACCOUNT_NAME_PORT,
          useValue: accountName,
        },
      ],
    }));
    await module.init();
    links = module.get(AccessLinkService);
    server = module.get(ServerService);
  });

  afterEach(async () => {
    await module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("holds no link until one is opened", async () => {
    await expect(links.current()).resolves.toBeNull();
  });

  it.each([
    {
      opened: "an invitation",
      kind: "join",
      server: SERVER,
      expected: { kind: "invitation", host: "verdikt.northwind.dev" },
    },
    {
      opened: "a reset link to an address it cannot reach",
      kind: "reset",
      server: "ftp://elsewhere",
      expected: { kind: "reset", host: "ftp://elsewhere" },
    },
  ] as const)(
    "says the kind and the host of $opened as it opens it, without a call",
    ({ kind, server: address, expected }) => {
      expect(links.open({ kind, server: address, token: "reset" })).toEqual(
        expected,
      );
      expect(api.inspections).toBe(0);
    },
  );

  it("inspects the opened link once, and keeps what the server said", async () => {
    open("invitation");

    const expected = {
      kind: "invitation",
      state: "valid",
      organisation: "Northwind",
      host: "verdikt.northwind.dev",
      origin: SERVER,
      invitedBy: "Léa Moreau",
      email: null,
      copiesConversations: false,
      sendRules: null,
    };
    await expect(
      Promise.all([links.current(), links.current()]),
    ).resolves.toEqual([expected, expected]);
    await expect(links.current()).resolves.toEqual(expected);
    expect(api.inspections).toBe(1);
  });

  it("keeps no failure: the next look asks the server again", async () => {
    await script({ answers: "unreachable" });
    open("invitation");
    await expect(links.current()).rejects.toThrow(ServerUnreachableException);

    await script();

    await expect(links.current()).resolves.toMatchObject({ state: "valid" });
    expect(api.inspections).toBe(1);
  });

  it.each([
    {
      refused: "too many attempts",
      answers: "busy",
      error: ServerTooManyAttemptsException,
    },
    {
      refused: "an app too old for the server",
      appFloor: { protocol: 9, release: "9.0.0" },
      error: ServerAppTooOldException,
    },
  ] as const)(
    "says $refused when it inspects",
    async ({ refused: _refused, error, ...changes }) => {
      await script(changes);
      open("invitation");

      await expect(links.current()).rejects.toThrow(error);
    },
  );

  it("knows an address it cannot reach as an unknown link, without a call", async () => {
    links.open({ kind: "reset", server: "ftp://elsewhere", token: "reset" });

    await expect(links.current()).resolves.toEqual({
      kind: "reset",
      state: "unknown",
      organisation: null,
      host: "ftp://elsewhere",
      origin: null,
      invitedBy: null,
      email: null,
      copiesConversations: false,
      sendRules: null,
    });
    expect(api.inspections).toBe(0);
  });

  it("says that the server of the link copies conversations, once it names the feature (ADR-0112)", async () => {
    await script({ features: [CONVERSATIONS_FEATURE] });
    open("invitation");

    await expect(links.current()).resolves.toMatchObject({
      state: "valid",
      copiesConversations: true,
    });
  });

  it("knows a token the server does not know as an unknown link", async () => {
    open("forged");

    await expect(links.current()).resolves.toMatchObject({
      kind: "invitation",
      state: "unknown",
      host: "verdikt.northwind.dev",
    });
  });

  it("says an expired link no longer works", async () => {
    open("expired");

    await expect(links.current()).resolves.toMatchObject({ state: "expired" });
    await expect(
      links.accept({
        email: "sam@northwind.dev",
        password: PASSWORD,
        name: null,
      }),
    ).rejects.toThrow(ServerAccessLinkSpentException);
  });

  it("replaces the link that waits with the next one", async () => {
    open("invitation");
    open("reset", "reset");

    await expect(links.current()).resolves.toMatchObject({
      kind: "reset",
      email: "alex@northwind.dev",
    });
  });

  it("forgets the link once dismissed", async () => {
    open("invitation");

    links.dismiss();

    await expect(links.current()).resolves.toBeNull();
  });

  it("exchanges an invitation for a session, then forgets the link", async () => {
    open("invitation");

    await links.accept({
      email: "sam@northwind.dev",
      password: PASSWORD,
      name: null,
    });

    await expect(sessionNow(server)).resolves.toMatchObject({
      organisation: "Northwind",
      email: "sam@northwind.dev",
      role: "member",
      host: "verdikt.northwind.dev",
    });
    await expect(links.current()).resolves.toBeNull();
  });

  it("sends the name the newcomer typed with the acceptance", async () => {
    const accepting = vi.spyOn(api, "acceptAccessLink");
    open("invitation");

    await links.accept({
      email: "sam@northwind.dev",
      password: PASSWORD,
      name: "Sam R.",
    });

    expect(accepting).toHaveBeenCalledWith(
      SERVER,
      expect.objectContaining({ name: "Sam R." }),
    );
  });

  it("suggests the name of the macOS account to a newcomer, read once", async () => {
    const read = vi.spyOn(accountName, "read");

    await expect(links.suggestedName()).resolves.toBe("Sam Rivera");
    await expect(links.suggestedName()).resolves.toBe("Sam Rivera");

    expect(read).toHaveBeenCalledOnce();
  });

  it("uses the email the link carries", async () => {
    open("named-invitation");

    await links.accept({ email: null, password: PASSWORD, name: null });

    await expect(sessionNow(server)).resolves.toMatchObject({
      email: "ines@northwind.dev",
    });
  });

  it("does not spend the link while the keychain cannot keep the session", async () => {
    cipher.answers = false;
    open("invitation");

    await expect(
      links.accept({
        email: "sam@northwind.dev",
        password: PASSWORD,
        name: null,
      }),
    ).rejects.toThrow(ServerKeychainUnavailableException);

    await expect(links.current()).resolves.toMatchObject({ state: "valid" });
    await expect(
      api.inspectAccessLink(SERVER, "invitation"),
    ).resolves.toMatchObject({
      value: { state: "valid" },
    });
  });

  it("signs in with the password just created when the server already spent the link for it", async () => {
    open("invitation");
    await links.current();
    const lost: AcceptAccessLinkInput = {
      token: "invitation",
      email: "sam@northwind.dev",
      password: PASSWORD,
      deviceName: "MacBook Pro",
      appVersion: "0.1.0",
      name: null,
    };
    await api.acceptAccessLink(SERVER, lost);

    await links.accept({
      email: "sam@northwind.dev",
      password: PASSWORD,
      name: null,
    });

    await expect(sessionNow(server)).resolves.toMatchObject({
      email: "sam@northwind.dev",
    });
    await expect(links.current()).resolves.toBeNull();
  });

  it("says a link spent by someone else is used", async () => {
    open("invitation");
    await links.current();
    await api.acceptAccessLink(SERVER, {
      token: "invitation",
      email: "sam@northwind.dev",
      password: PASSWORD,
      deviceName: "MacBook Pro",
      appVersion: "0.1.0",
      name: null,
    });

    await expect(
      links.accept({
        email: "sam@northwind.dev",
        password: "another-password",
        name: null,
      }),
    ).rejects.toThrow(ServerAccessLinkSpentException);

    await expect(links.current()).resolves.toMatchObject({
      state: "used",
      organisation: "Northwind",
    });
    await expect(sessionNow(server)).resolves.toBeNull();
  });

  it.each([
    {
      refused: "without an email",
      email: null,
      error: ServerEmailRequiredException,
    },
    {
      refused: "with the email of a member",
      email: "alex@northwind.dev",
      error: ServerEmailTakenException,
    },
  ])(
    "refuses an invitation $refused, and keeps the link",
    async ({ email, error }) => {
      open("invitation");

      await expect(
        links.accept({ email, password: PASSWORD, name: null }),
      ).rejects.toThrow(error);

      await expect(links.current()).resolves.toMatchObject({ state: "valid" });
    },
  );

  it.each([
    {
      refused: "a server out of reach",
      answers: "unreachable",
      error: ServerUnreachableException,
    },
    {
      refused: "too many attempts",
      answers: "busy",
      error: ServerTooManyAttemptsException,
    },
  ] as const)(
    "says $refused when it accepts, and keeps the link",
    async ({ answers, error }) => {
      open("invitation");
      await links.current();
      await script({ answers });

      await expect(
        links.accept({
          email: "sam@northwind.dev",
          password: PASSWORD,
          name: null,
        }),
      ).rejects.toThrow(error);

      await expect(links.current()).resolves.toMatchObject({ state: "valid" });
    },
  );

  it("refuses to accept when no link waits", async () => {
    await expect(
      links.accept({
        email: "sam@northwind.dev",
        password: PASSWORD,
        name: null,
      }),
    ).rejects.toThrow(ServerAccessLinkSpentException);
  });

  it("says a spent link is used when it has no email to sign in with", async () => {
    open("invitation");
    await links.current();
    await api.acceptAccessLink(SERVER, {
      token: "invitation",
      email: "sam@northwind.dev",
      password: PASSWORD,
      deviceName: "MacBook Pro",
      appVersion: "0.1.0",
      name: null,
    });

    await expect(
      links.accept({ email: null, password: PASSWORD, name: null }),
    ).rejects.toThrow(ServerAccessLinkSpentException);

    await expect(links.current()).resolves.toMatchObject({ state: "used" });
  });

  it("says a spent link is used when the email typed to sign in with is malformed", async () => {
    open("invitation");
    await links.current();
    await api.acceptAccessLink(SERVER, {
      token: "invitation",
      email: "sam@northwind.dev",
      password: PASSWORD,
      deviceName: "MacBook Pro",
      appVersion: "0.1.0",
      name: null,
    });

    await expect(
      links.accept({ email: "sam", password: PASSWORD, name: null }),
    ).rejects.toThrow(ServerAccessLinkSpentException);

    await expect(links.current()).resolves.toMatchObject({ state: "used" });
  });

  it("says the sign-in failed, not that a spent link is used, when the server refuses it for a reason the app does not know", async () => {
    open("invitation");
    await links.current();
    await api.acceptAccessLink(SERVER, {
      token: "invitation",
      email: "sam@northwind.dev",
      password: PASSWORD,
      deviceName: "MacBook Pro",
      appVersion: "0.1.0",
      name: null,
    });
    vi.spyOn(api, "signIn").mockResolvedValue({
      ok: false,
      failure: "refused",
      reason: "bad-request",
    });

    await expect(
      links.accept({
        email: "sam@northwind.dev",
        password: PASSWORD,
        name: null,
      }),
    ).rejects.toThrow(ServerSignInFailedException);
  });

  it("refuses a link that signs another member in while this device is connected, and keeps the session", async () => {
    await server.connect({
      server: SERVER,
      email: "alex@northwind.dev",
      password: "correct-horse",
    });
    open("invitation");

    await expect(
      links.accept({
        email: "sam@northwind.dev",
        password: PASSWORD,
        name: null,
      }),
    ).rejects.toThrow(ServerOtherMemberException);

    await expect(sessionNow(server)).resolves.toMatchObject({
      email: "alex@northwind.dev",
    });
  });

  it("signs the same member in again through a reset link while connected", async () => {
    await server.connect({
      server: SERVER,
      email: "alex@northwind.dev",
      password: "correct-horse",
    });
    open("reset", "reset");

    await links.accept({ email: null, password: PASSWORD, name: null });

    await expect(sessionNow(server)).resolves.toMatchObject({
      email: "alex@northwind.dev",
    });
  });

  it("signs a member in again through a reset link", async () => {
    open("reset", "reset");

    await links.accept({ email: null, password: PASSWORD, name: null });

    await expect(sessionNow(server)).resolves.toMatchObject({
      email: "alex@northwind.dev",
      role: "admin",
    });
  });

  it("leaves one session, and no link, when the same link is accepted twice at once", async () => {
    open("invitation");
    const answer = {
      email: "sam@northwind.dev",
      password: PASSWORD,
      name: null,
    };

    const accepted = await Promise.allSettled([
      links.accept(answer),
      links.accept(answer),
    ]);

    expect(accepted.map(({ status }) => status)).toContain("fulfilled");
    await expect(server.connections()).resolves.toMatchObject([
      { session: { email: "sam@northwind.dev" }, link: "reachable" },
    ]);
    await expect(links.current()).resolves.toBeNull();
  });

  it("signs in at the next try when the server spent the link but did not say who joined", async () => {
    open("invitation");
    const answer = {
      email: "sam@northwind.dev",
      password: PASSWORD,
      name: null,
    };
    vi.spyOn(api, "me").mockResolvedValueOnce({
      ok: false,
      failure: "unreachable",
    });
    await expect(links.accept(answer)).rejects.toThrow(
      ServerUnreachableException,
    );
    await expect(sessionNow(server)).resolves.toBeNull();

    await links.accept(answer);

    await expect(sessionNow(server)).resolves.toMatchObject({
      email: "sam@northwind.dev",
    });
    await expect(links.current()).resolves.toBeNull();
  });

  it.each(["expired", "unknown"] as const)(
    "says a link the server calls %s only once it is accepted no longer works",
    async (state) => {
      open("invitation");
      await links.current();
      vi.spyOn(api, "acceptAccessLink").mockResolvedValue({
        ok: false,
        failure: "refused",
        reason: `link-${state}`,
      });

      await expect(
        links.accept({
          email: "sam@northwind.dev",
          password: PASSWORD,
          name: null,
        }),
      ).rejects.toThrow(ServerAccessLinkSpentException);

      await expect(links.current()).resolves.toEqual({
        kind: "invitation",
        state,
        origin: "https://verdikt.northwind.dev",
        organisation: "Northwind",
        host: "verdikt.northwind.dev",
        invitedBy: null,
        email: null,
        copiesConversations: false,
        sendRules: null,
      });
    },
  );

  it("keeps the link opened while another one was being accepted", async () => {
    open("invitation");
    await links.current();
    const answered = Promise.withResolvers<void>();
    const accept = FakeServerApiAdapter.prototype.acceptAccessLink;
    const asked = vi
      .spyOn(api, "acceptAccessLink")
      .mockImplementationOnce(async (origin, input) => {
        await answered.promise;
        return accept.call(api, origin, input);
      });
    const accepting = links.accept({
      email: "sam@northwind.dev",
      password: PASSWORD,
      name: null,
    });
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalledOnce();
    });

    open("reset", "reset");
    answered.resolve();
    await accepting;

    await expect(links.current()).resolves.toMatchObject({
      kind: "reset",
      state: "valid",
    });
  });
});
