import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestingModule } from "@nestjs/testing";
import {
  FAKE_ORGANISATION_ID,
  type FakeServerScriptInput,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { SharedSkillUse } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerAddressInvalidException,
  ServerAppTooOldException,
  ServerKeychainUnavailableException,
  ServerSessionEndedException,
  ServerSkillUsesRefusedException,
  ServerSignInRefusedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type { ServerService } from "@repo/core/modules/server/server.service";
import {
  announced,
  type BootedServer,
  bootServerService,
  CONNECT_INPUT,
  keepSessionSecret,
  keepSessionSecretInVersion2,
  keptSessionSecret,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import {
  type BusyMethod,
  type HeldAnswer,
  type HeldMethod,
  type RecordingServer,
  StubCipher,
} from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SAM = {
  email: "sam@northwind.dev",
  password: "staple-battery",
  role: "member",
} as const;

function use(id: string): SharedSkillUse {
  return {
    id,
    at: "2026-12-06T09:30:00.000Z",
    skill: "review-pr",
    level: "organisation",
    caller: "person",
    flow: null,
    flowLevel: null,
    flowRun: null,
    flowStep: null,
    repo: "verdikt",
    task: "task-1",
    session: "session-1",
    conversation: null,
    model: "opus",
    effort: null,
  };
}
const FIRST = use("0193a0c2-7b1e-7c3a-9f00-000000000001");
const SECOND = use("0193a0c2-7b1e-7c3a-9f00-000000000002");

describe("ServerService", () => {
  let directory: string;
  let scriptFile: string;
  let cipher: StubCipher;
  const modules: TestingModule[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-server-"));
    scriptFile = join(directory, "test-server.json");
    cipher = new StubCipher();
    await script();
  });

  afterEach(async () => {
    await Promise.all(modules.splice(0).map((module) => module.close()));
    await rm(directory, { recursive: true, force: true });
  });

  async function script(
    changes: Partial<FakeServerScriptInput> = {},
  ): Promise<void> {
    await writeFile(
      scriptFile,
      JSON.stringify({ ...SERVER_SCRIPT, ...changes }),
    );
  }

  async function boot(): Promise<BootedServer> {
    const booted = await bootServerService({ directory, scriptFile, cipher });
    modules.push(booted.module);
    return booted;
  }

  async function connectedThenRelaunched(): Promise<BootedServer> {
    await (await boot()).service.connect(CONNECT_INPUT);
    return boot();
  }

  it("has no session before Connect, and reads no secret file to say so", async () => {
    const { service } = await boot();

    await expect(service.current()).resolves.toBeNull();
    await expect(service.sessionState()).resolves.toBe("signed-out");
  });

  it("checks the server, signs in with this device's name, asks who signed in, then keeps the session", async () => {
    const { service, server } = await boot();

    await service.connect(CONNECT_INPUT);

    expect(server.calls).toEqual([
      "compatibility https://verdikt.northwind.dev",
      "signIn https://verdikt.northwind.dev",
      "me",
    ]);
    expect(server.signIns).toEqual([
      {
        email: "alex@northwind.dev",
        password: "correct-horse",
        deviceName: "MacBook Pro 14″",
        appVersion: "0.1.0",
      },
    ]);
    await expect(service.current()).resolves.toMatchObject({
      origin: "https://verdikt.northwind.dev",
      host: "verdikt.northwind.dev",
      organisation: "Northwind",
      email: "alex@northwind.dev",
      role: "member",
    });
    await expect(service.sessionState()).resolves.toBe("signed-in");
  });

  it("finds the session again after a restart", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);

    const { service, server } = await boot();

    await expect(service.current()).resolves.toMatchObject({
      organisation: "Northwind",
      email: "alex@northwind.dev",
    });
    expect(server.calls).toEqual([]);
  });

  it("keeps nothing readable in clear beside the database", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);

    const kept = await readFile(join(directory, "secrets.json"), "utf8");

    expect(kept).not.toContain("alex@northwind.dev");
    expect(kept).not.toContain("fake-session:");
  });

  it("refuses an address it cannot read, without calling the server", async () => {
    const { service, server } = await boot();

    await expect(
      service.connect({
        ...CONNECT_INPUT,
        server: "http://verdikt.northwind.dev",
      }),
    ).rejects.toThrow(ServerAddressInvalidException);
    expect(server.calls).toEqual([]);
  });

  it("says the server is unreachable when it does not answer", async () => {
    await script({ answers: "unreachable" });
    const { service } = await boot();

    await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
      ServerUnreachableException,
    );
    await expect(service.current()).resolves.toBeNull();
  });

  it("says the app is too old for the server, and does not sign in", async () => {
    await script({ appFloor: { protocol: 2, release: "0.4.0" } });
    const { service, server } = await boot();

    await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
      ServerAppTooOldException,
    );
    expect(server.calls).toEqual([
      "compatibility https://verdikt.northwind.dev",
    ]);
  });

  it("says the server is too old for the app", async () => {
    await script({ protocol: 0, release: "0.0.9" });
    const { service } = await boot();

    await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
      ServerTooOldException,
    );
  });

  it("says the server refused a wrong password", async () => {
    const { service } = await boot();

    await expect(
      service.connect({ ...CONNECT_INPUT, password: "wrong" }),
    ).rejects.toThrow(ServerSignInRefusedException);
  });

  it.each([
    ["signs the session it replaces out of the server", false],
    ["keeps the new session when the old one cannot be signed out", true],
  ])("%s", async (_name, signOutFails) => {
    await script({ accounts: [...SERVER_SCRIPT.accounts, SAM] });
    const { service, server } = await boot();
    await service.connect(CONNECT_INPUT);
    const replaced = (await service.current())?.token;
    server.signOutFails = signOutFails;

    await service.connect({
      ...CONNECT_INPUT,
      email: SAM.email,
      password: SAM.password,
    });

    await vi.waitFor(() => {
      expect(server.calls.at(-1)).toBe(`signOut ${String(replaced)}`);
    });
    await expect(service.current()).resolves.toMatchObject({
      email: SAM.email,
    });
  });

  it.each<BusyMethod>(["compatibility", "signIn", "me"])(
    "says there were too many attempts when the server is busy at %s",
    async (method) => {
      const { service, server } = await boot();
      server.busy.add(method);

      await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
        ServerTooManyAttemptsException,
      );
      await expect(service.current()).resolves.toBeNull();
    },
  );

  it("signs out and says unreachable when the server does not say who signed in", async () => {
    const { service, server } = await boot();
    server.meFails = true;

    await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
      ServerUnreachableException,
    );
    expect(server.calls.at(-1)).toMatch(/^signOut /);
    await expect(service.current()).resolves.toBeNull();
  });

  it("signs out the session it opened when the keychain does not keep it", async () => {
    cipher.answers = false;
    const { service, server } = await boot();

    await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
      ServerKeychainUnavailableException,
    );
    expect(server.calls.at(-1)).toMatch(/^signOut /);
    await expect(service.current()).resolves.toBeNull();
  });

  it("says the session is unreadable, not signed out, while the keychain does not answer, and announces it once it does", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);
    cipher.answers = false;
    const { service, events } = await boot();
    const heard = announced(events);

    await expect(service.current()).resolves.toBeNull();
    await expect(service.sessionState()).resolves.toBe("unreadable");
    expect(heard).toEqual([]);
    cipher.answers = true;

    await expect(service.sessionState()).resolves.toBe("signed-in");
    await expect(service.current()).resolves.toMatchObject({
      organisation: "Northwind",
    });
    expect(heard).toEqual(["connected"]);
  });

  it("announces solo when an unreadable session turns out to be gone once the keychain answers", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);
    cipher.answers = false;
    const { service, events } = await boot();
    const heard = announced(events);
    await expect(service.sessionState()).resolves.toBe("unreadable");
    await rm(join(directory, "secrets.json"));
    cipher.answers = true;

    await expect(service.sessionState()).resolves.toBe("signed-out");
    expect(heard).toEqual(["solo"]);
  });

  it("says signed out once the session is disconnected while the keychain does not answer", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);
    cipher.answers = false;
    const { service } = await boot();
    await expect(service.sessionState()).resolves.toBe("unreadable");

    await service.disconnect();

    await expect(service.sessionState()).resolves.toBe("signed-out");
  });

  it("says signed out before Connect", async () => {
    const { service } = await boot();

    await expect(service.sessionState()).resolves.toBe("signed-out");
  });

  it("is solo, and leaves the secret as it is, when the kept session cannot be read", async () => {
    await keepSessionSecret(directory, "not a session");
    const { service } = await boot();

    await expect(service.current()).resolves.toBeNull();
    await expect(service.sessionState()).resolves.toBe("signed-out");
    await expect(keptSessionSecret(directory)).resolves.toBe("not a session");
  });

  async function revokedThenReconnectedWhile(
    method: HeldMethod,
    start: (service: ServerService) => Promise<unknown>,
  ): Promise<{
    service: ServerService;
    server: RecordingServer;
    inFlight: Promise<unknown>;
    answer: (answer: HeldAnswer) => void;
  }> {
    const { service, server } = await connectedThenRelaunched();
    await service.check();
    const answer = server.hold(method);
    const asked = server.calls.filter((call) => call.startsWith(method)).length;
    const inFlight = start(service);
    inFlight.catch(() => undefined);
    await vi.waitFor(() => {
      expect(
        server.calls.filter((call) => call.startsWith(method)),
      ).toHaveLength(asked + 1);
    });
    await script({ session: "revoked" });
    await expect(service.signOutDevice("mac-mini")).rejects.toThrow(
      ServerSessionEndedException,
    );
    await script({ organisation: "Contoso" });
    await service.connect(CONNECT_INPUT);
    return { service, server, inFlight, answer };
  }

  async function keptOrganisation(): Promise<string | null> {
    return (await (await boot()).service.current())?.organisation ?? null;
  }

  describe("the link to the server", () => {
    it("is reachable right after Connect, and unchecked after a relaunch", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);
      expect(service.link()).toBe("reachable");

      expect((await boot()).service.link()).toBe("unchecked");
    });

    it("checks the compatibility then who holds the session, and calls the link reachable", async () => {
      const { service, server } = await connectedThenRelaunched();

      await service.check();

      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
        "me",
      ]);
      expect(service.link()).toBe("reachable");
    });

    it("calls the link unreachable when the server does not answer a check, without failing", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ answers: "unreachable" });

      await expect(service.check()).resolves.toBeUndefined();

      expect(service.link()).toBe("unreachable");
      await expect(service.sessionState()).resolves.toBe("signed-in");
    });

    it("calls the link unreachable when only the server's answer about the session is missing", async () => {
      const { service, server } = await connectedThenRelaunched();
      server.meFails = true;

      await service.check();

      expect(service.link()).toBe("unreachable");
    });

    it.each<BusyMethod>(["compatibility", "me"])(
      "keeps the link reachable, without failing, when the server is busy at a check's %s",
      async (method) => {
        const { service, server } = await connectedThenRelaunched();
        server.busy.add(method);

        await expect(service.check()).resolves.toBeUndefined();

        expect(service.link()).toBe("reachable");
        await expect(service.sessionState()).resolves.toBe("signed-in");
      },
    );

    it("calls the link reachable again once a check succeeds", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ answers: "unreachable" });
      await service.check();

      await script();
      await service.check();

      expect(service.link()).toBe("reachable");
    });

    it("runs one check for checks asked at the same time", async () => {
      const { service, server } = await connectedThenRelaunched();

      await Promise.all([service.check(), service.check(), service.check()]);

      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
        "me",
      ]);
    });

    it("checks nothing while the app is solo", async () => {
      const { service, server } = await boot();

      await service.check();

      expect(server.calls).toEqual([]);
    });

    it("goes back to solo and forgets the session the server revoked", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ session: "revoked" });

      await expect(service.check()).rejects.toThrow(
        ServerSessionEndedException,
      );

      await expect(service.sessionState()).resolves.toBe("signed-out");
      await expect((await boot()).service.sessionState()).resolves.toBe(
        "signed-out",
      );
    });

    it("keeps the organisation, the email and the role the server answers now", async () => {
      const { service } = await connectedThenRelaunched();
      await script({
        organisation: "Northwind Traders",
        accounts: [
          {
            email: "alex@northwind.dev",
            password: "correct-horse",
            role: "admin",
          },
        ],
      });

      await service.check();

      await expect(service.current()).resolves.toMatchObject({
        organisation: "Northwind Traders",
        role: "admin",
      });
      await expect((await boot()).service.current()).resolves.toMatchObject({
        organisation: "Northwind Traders",
        role: "admin",
      });
    });

    it("never calls the server on its own, even 30 s after the last call", async () => {
      const { service, server } = await connectedThenRelaunched();
      await service.check();
      server.calls.length = 0;
      vi.useFakeTimers();
      try {
        await vi.advanceTimersByTimeAsync(30_000);
      } finally {
        vi.useRealTimers();
      }

      expect(server.calls).toEqual([]);
    });
  });

  describe("Disconnect", () => {
    it("forgets the session in memory and in the keychain, says so, then signs the token out", async () => {
      const { service, server, events } = await connectedThenRelaunched();
      const token = (await service.current())?.token;
      const heard = announced(events);

      await service.disconnect();

      expect(heard).toEqual(["solo"]);
      await expect(service.sessionState()).resolves.toBe("signed-out");
      expect(service.link()).toBe("unchecked");
      await vi.waitFor(() => {
        expect(server.calls.at(-1)).toBe(`signOut ${String(token)}`);
      });
      await expect((await boot()).service.sessionState()).resolves.toBe(
        "signed-out",
      );
    });

    it("goes back to solo before the server answers the sign-out", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      server.hold("signOut");

      await service.disconnect();

      await expect(service.sessionState()).resolves.toBe("signed-out");
    });

    it.each([
      {
        name: "does not answer",
        changes: { answers: "unreachable" as const },
        signOutFails: false,
      },
      { name: "fails to load its client", changes: {}, signOutFails: true },
    ])(
      "goes back to solo, and fails nothing, when the server $name",
      async ({ changes, signOutFails }) => {
        const { service, server } = await boot();
        await service.connect(CONNECT_INPUT);
        await script(changes);
        server.signOutFails = signOutFails;

        await expect(service.disconnect()).resolves.toBeUndefined();

        await vi.waitFor(() => {
          expect(server.calls.at(-1)).toMatch(/^signOut /);
        });
        await expect(service.sessionState()).resolves.toBe("signed-out");
      },
    );

    it("stays connected, and fails, when the keychain does not forget the session", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      server.calls.length = 0;
      await chmod(directory, 0o500);

      try {
        await expect(service.disconnect()).rejects.toThrow(/EACCES/u);
      } finally {
        await chmod(directory, 0o700);
      }

      await expect(service.sessionState()).resolves.toBe("signed-in");
      expect(server.calls).toEqual([]);
    });

    it("does nothing while the app is solo", async () => {
      const { service, server, events } = await boot();
      const heard = announced(events);

      await service.disconnect();

      expect(heard).toEqual([]);
      expect(server.calls).toEqual([]);
    });

    it("drops a Connect still asking who signed in, and signs its token out", async () => {
      const { service, server } = await boot();
      const answer = server.hold("me");
      const connecting = service.connect(CONNECT_INPUT);
      connecting.catch(() => undefined);
      await vi.waitFor(() => {
        expect(server.calls.at(-1)).toBe("me");
      });

      await service.disconnect();
      answer({
        ok: true,
        value: {
          organisation: "Northwind",
          organisationId: null,
          pluginRepository: null,
          memberId: null,
          email: "alex@northwind.dev",
          role: "member",
        },
      });

      await expect(connecting).rejects.toThrow(ServerSessionEndedException);
      await expect(service.sessionState()).resolves.toBe("signed-out");
      await expect((await boot()).service.sessionState()).resolves.toBe(
        "signed-out",
      );
      await vi.waitFor(() => {
        expect(server.calls.at(-1)).toMatch(/^signOut /);
      });
    });

    it.each([
      { name: "while the app is solo", connected: false },
      { name: "over a session already kept", connected: true },
    ])(
      "leaves no session in the keychain when it comes while Connect writes one $name",
      async ({ connected }) => {
        const { service } = await boot();
        if (connected) {
          await service.connect(CONNECT_INPUT);
        }
        const writing = cipher.hold();
        const connecting = service.connect(CONNECT_INPUT);
        connecting.catch(() => undefined);
        await writing.reached;

        const disconnecting = service.disconnect();
        writing.release();
        await disconnecting;

        await connecting.catch(() => undefined);
        await expect(service.sessionState()).resolves.toBe("signed-out");
        await expect((await boot()).service.sessionState()).resolves.toBe(
          "signed-out",
        );
      },
    );

    it("leaves no session in the keychain when it comes while a check writes the refreshed one", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ organisation: "Contoso" });
      const writing = cipher.hold();
      const checking = service.check();
      await writing.reached;

      const disconnecting = service.disconnect();
      writing.release();
      await disconnecting;
      await checking;

      await expect(service.sessionState()).resolves.toBe("signed-out");
      await expect((await boot()).service.sessionState()).resolves.toBe(
        "signed-out",
      );
    });
  });

  describe("the devices", () => {
    it("checks the server once in this launch before the first call", async () => {
      await (await boot()).service.connect(CONNECT_INPUT);
      const { service, server } = await boot();

      const devices = await service.listDevices();
      await service.listDevices();

      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
        "me",
        "listDevices",
        "listDevices",
      ]);
      expect(devices).toMatchObject([
        { name: "MacBook Pro 14″", appVersion: "0.1.0", current: true },
        { id: "mac-mini", name: "Mac mini (office)", current: false },
      ]);
    });

    it("signs another device out, which the list no longer has", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);

      await service.signOutDevice("mac-mini");
      await service.signOutDevice("mac-mini");

      await expect(service.listDevices()).resolves.toMatchObject([
        { current: true },
      ]);
    });

    it("says there were too many attempts, and keeps the link reachable, when the server is busy", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      server.busy.add("listDevices");

      await expect(service.listDevices()).rejects.toThrow(
        ServerTooManyAttemptsException,
      );
      expect(service.link()).toBe("reachable");
    });

    it("says the server is unreachable, and calls the link so, when a call gets no answer", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);
      await script({ answers: "unreachable" });

      await expect(service.listDevices()).rejects.toThrow(
        ServerUnreachableException,
      );
      expect(service.link()).toBe("unreachable");

      await script();
      await service.listDevices();
      expect(service.link()).toBe("reachable");
    });

    it("says the session ended, and goes back to solo, when a call is no longer authorized", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);
      await script({ session: "revoked" });

      await expect(service.signOutDevice("mac-mini")).rejects.toThrow(
        ServerSessionEndedException,
      );
      await expect(service.sessionState()).resolves.toBe("signed-out");
    });

    it("says the session ended, without calling the server, while the app is solo", async () => {
      const { service, server } = await boot();

      await expect(service.listDevices()).rejects.toThrow(
        ServerSessionEndedException,
      );
      expect(server.calls).toEqual([]);
    });
  });

  describe("the compatibility verdict", () => {
    it("is null while the versions go together", async () => {
      const { service } = await connectedThenRelaunched();

      await service.check();

      await expect(service.incompatibility()).resolves.toBeNull();
    });

    it("says the app is too old once a check reads a higher app floor, without asking who holds the session", async () => {
      const { service, server } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });

      await service.check();

      await expect(service.incompatibility()).resolves.toEqual({
        outdated: "app",
        version: "0.1.0",
        neededVersion: "0.4.0",
      });
      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
      ]);
      expect(service.link()).toBe("reachable");
    });

    it("says the server is too old once a check reads a lower server protocol", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ protocol: 0, release: "0.0.9" });

      await service.check();

      await expect(service.incompatibility()).resolves.toEqual({
        outdated: "server",
        version: "0.0.9",
        neededVersion: "0.1.0",
      });
    });

    it("holds while a later check gets no answer", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await service.check();

      await script({ answers: "unreachable" });
      await service.check();

      await expect(service.incompatibility()).resolves.toMatchObject({
        outdated: "app",
      });
      expect(service.link()).toBe("unreachable");
    });

    it("never comes from a compatibility answer the app cannot read", async () => {
      const { service } = await connectedThenRelaunched();
      await writeFile(scriptFile, JSON.stringify({ answers: "ok" }));

      await service.check();

      await expect(service.incompatibility()).resolves.toBeNull();
      expect(service.link()).toBe("unreachable");
    });

    it("lifts once a check reads compatible versions again", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await service.check();

      await script();
      await service.check();

      await expect(service.incompatibility()).resolves.toBeNull();
    });

    it("refuses every call without calling the server", async () => {
      const { service, server } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await service.check();
      server.calls.length = 0;

      await expect(service.listDevices()).rejects.toThrow(
        ServerAppTooOldException,
      );
      await script({ protocol: 0, release: "0.0.9" });
      await service.check();
      server.calls.length = 0;
      await expect(service.signOutDevice("mac-mini")).rejects.toThrow(
        ServerTooOldException,
      );
      expect(server.calls).toEqual([]);
    });

    it("is refused before the first call of a launch whose first check finds it", async () => {
      await (await boot()).service.connect(CONNECT_INPUT);
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      const { service, server } = await boot();

      await expect(service.listDevices()).rejects.toThrow(
        ServerAppTooOldException,
      );
      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
      ]);
    });

    it("holds after a relaunch whose first check gets no answer", async () => {
      const { service: before } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await before.check();
      await script({ answers: "unreachable" });

      const { service, server } = await boot();

      await expect(service.incompatibility()).resolves.toEqual({
        outdated: "app",
        version: "0.1.0",
        neededVersion: "0.4.0",
      });
      await service.check();
      await expect(service.incompatibility()).resolves.toMatchObject({
        outdated: "app",
      });
      expect(service.link()).toBe("unreachable");
      await expect(service.listDevices()).rejects.toThrow(
        ServerAppTooOldException,
      );
      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
      ]);
    });

    it("lifts after a relaunch once a check reads compatible versions, and stays lifted", async () => {
      const { service: before } = await connectedThenRelaunched();
      await script({ protocol: 0, release: "0.0.9" });
      await before.check();
      await script();

      const { service } = await boot();
      await service.check();

      await expect(service.incompatibility()).resolves.toBeNull();
      await expect(
        (await boot()).service.incompatibility(),
      ).resolves.toBeNull();
    });

    it("holds in memory only when the keychain does not keep it", async () => {
      const { service } = await connectedThenRelaunched();
      await service.current();
      cipher.answers = false;
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });

      await service.check();

      await expect(service.incompatibility()).resolves.toMatchObject({
        outdated: "app",
      });
      cipher.answers = true;
      await expect(
        (await boot()).service.incompatibility(),
      ).resolves.toBeNull();
    });

    it("is null for a session kept before the verdict was kept with it", async () => {
      const session = JSON.stringify({
        v: 1,
        value: {
          origin: "https://verdikt.northwind.dev",
          host: "verdikt.northwind.dev",
          token: "kept-token",
          organisation: "Northwind",
          email: "alex@northwind.dev",
          role: "member",
        },
      });
      await keepSessionSecret(directory, session);
      const { service } = await boot();

      await expect(service.current()).resolves.toMatchObject({
        organisation: "Northwind",
      });
      await expect(service.incompatibility()).resolves.toBeNull();
    });
  });

  it.each([
    { start: "it named none at Connect", older: false },
    { start: "the session was kept in version 2, before them", older: true },
  ])(
    "keeps the organisation and the member the server names, and learns them at the next check when $start",
    async ({ older }) => {
      const membership = {
        organisationId: FAKE_ORGANISATION_ID,
        memberId: memberIdOf("alex@northwind.dev"),
      };
      await script(older ? {} : { organisationId: null });
      await (await boot()).service.connect(CONNECT_INPUT);
      await script();
      if (older) {
        await keepSessionSecretInVersion2(directory);
      }
      const { service } = await boot();
      await expect(service.membership()).resolves.toBeNull();

      await service.check();

      await expect(service.membership()).resolves.toEqual(membership);
      await expect((await boot()).service.membership()).resolves.toEqual(
        membership,
      );
    },
  );

  it("learns at the next check that the server now publishes an organisation plugin repository", async () => {
    await script();
    await (await boot()).service.connect(CONNECT_INPUT);
    await script({ pluginRepository: "northwind/agent-skills" });
    const { service } = await boot();
    await expect(service.current()).resolves.toMatchObject({
      pluginRepository: null,
    });

    await service.check();

    await expect(service.current()).resolves.toMatchObject({
      pluginRepository: "northwind/agent-skills",
    });
    await expect((await boot()).service.current()).resolves.toMatchObject({
      pluginRepository: "northwind/agent-skills",
    });
  });

  describe("an answer that comes back after the session changed", () => {
    it("leaves the new session in the keychain when the old check is told it is no longer authorized", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "me",
        (running) => running.check(),
      );

      answer({ ok: false, failure: "unauthorized" });

      await expect(inFlight).resolves.toBeUndefined();
      await expect(service.current()).resolves.toMatchObject({
        organisation: "Contoso",
      });
      expect(service.link()).toBe("reachable");
      await expect(keptOrganisation()).resolves.toBe("Contoso");
    });

    it("does not put the old session back when the old check is answered", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "me",
        (running) => running.check(),
      );

      answer({
        ok: true,
        value: {
          organisation: "Northwind",
          organisationId: null,
          pluginRepository: null,
          memberId: null,
          email: "alex@northwind.dev",
          role: "admin",
        },
      });

      await inFlight;
      await expect(service.current()).resolves.toMatchObject({
        organisation: "Contoso",
        role: "member",
      });
      await expect(keptOrganisation()).resolves.toBe("Contoso");
    });

    it("does not call the new session unreachable when the old check gets no answer", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "me",
        (running) => running.check(),
      );

      answer({ ok: false, failure: "unreachable" });

      await inFlight;
      expect(service.link()).toBe("reachable");
    });

    it("checks the new session instead of joining the old check still in flight", async () => {
      const { service, server, inFlight, answer } =
        await revokedThenReconnectedWhile("me", (running) => running.check());
      server.calls.length = 0;

      await service.check();

      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
        "me",
      ]);
      answer({ ok: false, failure: "unreachable" });
      await inFlight;
    });

    it("says the old call's session ended, and leaves the new one, when the old call is no longer authorized", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "listDevices",
        (running) => running.listDevices(),
      );

      answer({ ok: false, failure: "unauthorized" });

      await expect(inFlight).rejects.toThrow(ServerSessionEndedException);
      await expect(keptOrganisation()).resolves.toBe("Contoso");
      expect(service.link()).toBe("reachable");
    });

    it("does not block the new session when the old check reads versions that do not go together", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "compatibility",
        (running) => running.check(),
      );

      answer({
        ok: true,
        value: {
          release: "0.4.0",
          protocol: 2,
          appFloor: { protocol: 2, release: "0.4.0" },
          features: [],
        },
      });

      await inFlight;
      await expect(service.incompatibility()).resolves.toBeNull();
      expect(service.link()).toBe("reachable");
    });

    it("leaves the new session's link alone when the old call gets no answer", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "listDevices",
        (running) => running.listDevices(),
      );

      answer({ ok: false, failure: "unreachable" });

      await expect(inFlight).rejects.toThrow(ServerUnreachableException);
      expect(service.link()).toBe("reachable");
    });
  });

  describe("the skill uses", () => {
    it("says the session ended while the app is solo", async () => {
      const { service } = await boot();

      await expect(service.appendSkillUses([FIRST])).rejects.toThrow(
        ServerSessionEndedException,
      );
    });

    it("says how many uses the server kept, and keeps a replayed one once", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);

      await expect(service.appendSkillUses([FIRST, SECOND])).resolves.toEqual({
        stored: 2,
        unfit: [],
      });
      await expect(service.appendSkillUses([SECOND])).resolves.toEqual({
        stored: 0,
        unfit: [],
      });
      expect(service.link()).toBe("reachable");
    });

    it("names the uses the server would refuse, without sending them, and sends the rest", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);

      await expect(
        service.appendSkillUses([{ ...FIRST, effort: "x".repeat(33) }, SECOND]),
      ).resolves.toEqual({ stored: 1, unfit: [FIRST.id] });
      await expect(service.appendSkillUses([FIRST])).resolves.toEqual({
        stored: 1,
        unfit: [],
      });
    });

    it("says the server refused a batch it does not take, and stays reachable", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      vi.spyOn(server, "appendSkillUses").mockResolvedValue({
        ok: false,
        failure: "refused",
        reason: "invalid",
      });

      await expect(service.appendSkillUses([FIRST])).rejects.toThrow(
        ServerSkillUsesRefusedException,
      );
      expect(service.link()).toBe("reachable");
    });

    it("says the server is unreachable when it does not answer", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);
      await script({ answers: "unreachable" });

      await expect(service.appendSkillUses([FIRST])).rejects.toThrow(
        ServerUnreachableException,
      );
      expect(service.link()).toBe("unreachable");
    });
  });
});
