import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import {
  FAKE_ORGANISATION_ID,
  type FakeServerScriptInput,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { SharedSkillUse } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ConnectServerCommand } from "@repo/core/modules/server/commands/connect-server/connect-server.command";
import {
  ServerAddressInvalidException,
  ServerOriginTakenException,
  ServerAppTooOldException,
  ServerKeychainUnavailableException,
  ServerNotAllowedException,
  ServerSessionEndedException,
  ServerSkillUsesRefusedException,
  ServerSignInRefusedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type {
  ServerConnection,
  ServerIncompatibility,
  ServerLink,
  ServerService,
  ServerSession,
} from "@repo/core/modules/server/server.service";
import {
  announced,
  type BootedServer,
  bootServerService,
  CONNECT_INPUT,
  keepSessionSecret,
  keptSessionSecret,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import {
  type BusyMethod,
  type HeldAnswer,
  type HeldMethod,
  type RecordingServer,
  StubCipher,
  signedOutOrganisationsOf,
} from "@repo/core/test-utils/server-testing";
import type { SharedFlowStepStart } from "@repo/server-contract/shared-flow-step-start";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = FAKE_ORGANISATION_ID;

function sessionOf(connection: ServerConnection | null): ServerSession | null {
  return connection?.session ?? null;
}

function incompatibilityOf(
  connection: ServerConnection | null,
): ServerIncompatibility | null {
  return connection?.incompatibility ?? null;
}

function linkOf(connection: ServerConnection | null): ServerLink {
  return connection?.link ?? "unchecked";
}

function isConnected(connections: readonly ServerConnection[]): boolean {
  return connections.length > 0;
}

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
    flowSteps: null,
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

function appended(service: ServerService, uses: SharedSkillUse[]) {
  return service.callSkillUses({
    orgId: ORG,
    send: (skillUses, session) => skillUses.append(session, uses),
  });
}

function startsAppended(service: ServerService, starts: SharedFlowStepStart[]) {
  return service.callSkillUses({
    orgId: ORG,
    send: (skillUses, session) =>
      skillUses.appendFlowStepStarts(session, starts),
  });
}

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

    await expect(service.connection(ORG).then(sessionOf)).resolves.toBeNull();
    await expect(service.connections().then(isConnected)).resolves.toBe(false);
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
    await expect(
      service.connection(ORG).then(sessionOf),
    ).resolves.toMatchObject({
      origin: "https://verdikt.northwind.dev",
      host: "verdikt.northwind.dev",
      organisation: "Northwind",
      email: "alex@northwind.dev",
      role: "member",
    });
    await expect(service.connections().then(isConnected)).resolves.toBe(true);
  });

  it("finds the session again after a restart", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);

    const { service, server } = await boot();

    await expect(
      service.connection(ORG).then(sessionOf),
    ).resolves.toMatchObject({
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
    await expect(service.connection(ORG).then(sessionOf)).resolves.toBeNull();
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
    const { service, server } = await boot();
    await service.connect(CONNECT_INPUT);
    const replaced = (await service.connection(ORG).then(sessionOf))?.token;
    server.signOutFails = signOutFails;

    await service.connect(CONNECT_INPUT);

    await vi.waitFor(() => {
      expect(server.calls.at(-1)).toBe(`signOut ${String(replaced)}`);
    });
    const kept = await service.connection(ORG).then(sessionOf);
    expect(kept?.token).not.toBe(replaced);
    expect(kept?.email).toBe(CONNECT_INPUT.email);
  });

  it.each<BusyMethod>(["compatibility", "signIn", "me"])(
    "says there were too many attempts when the server is busy at %s",
    async (method) => {
      const { service, server } = await boot();
      server.busy.add(method);

      await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
        ServerTooManyAttemptsException,
      );
      await expect(service.connection(ORG).then(sessionOf)).resolves.toBeNull();
    },
  );

  it("signs out and says unreachable when the server does not say who signed in", async () => {
    const { service, server } = await boot();
    server.meFails = true;

    await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
      ServerUnreachableException,
    );
    expect(server.calls.at(-1)).toMatch(/^signOut /);
    await expect(service.connection(ORG).then(sessionOf)).resolves.toBeNull();
  });

  it("signs out the session it opened when the keychain does not keep it", async () => {
    cipher.answers = false;
    const { service, server } = await boot();

    await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
      ServerKeychainUnavailableException,
    );
    expect(server.calls.at(-1)).toMatch(/^signOut /);
    await expect(service.connection(ORG).then(sessionOf)).resolves.toBeNull();
  });

  it("says the session is unreadable, not signed out, while the keychain does not answer, and announces it once it does", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);
    cipher.answers = false;
    const { service, events } = await boot();
    const heard = announced(events);

    await expect(service.connection(ORG).then(sessionOf)).resolves.toBeNull();
    await expect(service.sessionState()).resolves.toBe("unreadable");
    expect(heard).toEqual([]);
    cipher.answers = true;

    await expect(service.sessionState()).resolves.toBe("signed-in");
    await expect(
      service.connection(ORG).then(sessionOf),
    ).resolves.toMatchObject({
      organisation: "Northwind",
    });
    expect(heard).toEqual(["connected"]);
  });

  it("announces nothing when an unreadable session turns out to be gone once the keychain answers, since no organisation is left to name", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);
    cipher.answers = false;
    const { service, events } = await boot();
    const heard = announced(events);
    await expect(service.sessionState()).resolves.toBe("unreadable");
    await rm(join(directory, "secrets.json"));
    cipher.answers = true;

    await expect(service.sessionState()).resolves.toBe("signed-out");
    expect(heard).toEqual([]);
  });

  it("says signed out once the session is disconnected while the keychain does not answer", async () => {
    await (await boot()).service.connect(CONNECT_INPUT);
    cipher.answers = false;
    const { service } = await boot();
    await expect(service.sessionState()).resolves.toBe("unreadable");

    await service.disconnect(ORG);

    await expect(service.sessionState()).resolves.toBe("signed-out");
  });

  it("says signed out before Connect", async () => {
    const { service } = await boot();

    await expect(service.sessionState()).resolves.toBe("signed-out");
  });

  it("is solo, and leaves the secret as it is, when the kept session cannot be read", async () => {
    await keepSessionSecret(directory, "not a session");
    const { service } = await boot();

    await expect(service.connection(ORG).then(sessionOf)).resolves.toBeNull();
    await expect(keptSessionSecret(directory, "server-session")).resolves.toBe(
      "not a session",
    );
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
    await service.check(ORG);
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
    await expect(
      service.signOutDevice({ orgId: ORG, deviceId: "mac-mini" }),
    ).rejects.toThrow(ServerSessionEndedException);
    await script({ organisation: "Contoso" });
    await service.connect(CONNECT_INPUT);
    return { service, server, inFlight, answer };
  }

  async function keptOrganisation(): Promise<string | null> {
    return (
      (await (await boot()).service.connection(ORG).then(sessionOf))
        ?.organisation ?? null
    );
  }

  describe("the link to the server", () => {
    it("is reachable right after Connect, and unchecked after a relaunch", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");

      expect(linkOf(await (await boot()).service.connection(ORG))).toBe(
        "unchecked",
      );
    });

    it("checks the compatibility then who holds the session, and calls the link reachable", async () => {
      const { service, server } = await connectedThenRelaunched();

      await service.check(ORG);

      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
        "me",
      ]);
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("calls the link unreachable when the server does not answer a check, without failing", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ answers: "unreachable" });

      await expect(service.check(ORG)).resolves.toBeUndefined();

      expect(await service.connection(ORG).then(linkOf)).toBe("unreachable");
      await expect(service.connections().then(isConnected)).resolves.toBe(true);
    });

    it("calls the link unreachable when only the server's answer about the session is missing", async () => {
      const { service, server } = await connectedThenRelaunched();
      server.meFails = true;

      await service.check(ORG);

      expect(await service.connection(ORG).then(linkOf)).toBe("unreachable");
    });

    it.each<BusyMethod>(["compatibility", "me"])(
      "keeps the link reachable, without failing, when the server is busy at a check's %s",
      async (method) => {
        const { service, server } = await connectedThenRelaunched();
        server.busy.add(method);

        await expect(service.check(ORG)).resolves.toBeUndefined();

        expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
        await expect(service.connections().then(isConnected)).resolves.toBe(
          true,
        );
      },
    );

    it("disconnects a kept session a check found reachable, but not one opened in this launch", async () => {
      const { service: connected } = await connectedThenRelaunched();
      await connected.check(ORG);
      expect(await connected.connection(ORG).then(linkOf)).toBe("reachable");
      await expect(connected.disconnectUnlessOpened(ORG)).resolves.toBe(true);
      await expect(connected.connection(ORG)).resolves.toBeNull();

      await connected.connect(CONNECT_INPUT);
      await expect(connected.disconnectUnlessOpened(ORG)).resolves.toBe(false);
      await expect(connected.connection(ORG)).resolves.not.toBeNull();
    });

    it("calls the link reachable again once a check succeeds", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ answers: "unreachable" });
      await service.check(ORG);

      await script();
      await service.check(ORG);

      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("logs no change of the link when the first check after a relaunch finds the server", async () => {
      const { service, logger } = await connectedThenRelaunched();

      await service.check(ORG);

      expect(logger.messages("info")).not.toContain(
        "the link to the server changed",
      );
    });

    it("logs once each time the link changes, and not while it stays the same", async () => {
      const { service, logger } = await connectedThenRelaunched();
      await script({ answers: "unreachable" });
      await service.check(ORG);
      await service.check(ORG);

      await script();
      await service.check(ORG);

      expect(
        logger.entries
          .filter(({ message }) => message === "the link to the server changed")
          .map(({ level, fields }) => ({ level, fields })),
      ).toEqual([
        { level: "info", fields: { orgId: ORG, link: "unreachable" } },
        { level: "info", fields: { orgId: ORG, link: "reachable" } },
      ]);
    });

    it("runs one check for checks asked at the same time", async () => {
      const { service, server } = await connectedThenRelaunched();

      await Promise.all([
        service.check(ORG),
        service.check(ORG),
        service.check(ORG),
      ]);

      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
        "me",
      ]);
    });

    it("checks nothing while the app is solo", async () => {
      const { service, server } = await boot();

      await service.check(ORG);

      expect(server.calls).toEqual([]);
    });

    it("goes back to solo and forgets the session the server revoked", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ session: "revoked" });

      await expect(service.check(ORG)).rejects.toThrow(
        ServerSessionEndedException,
      );

      await expect(service.connections().then(isConnected)).resolves.toBe(
        false,
      );
      await expect(
        (await boot()).service.connections().then(isConnected),
      ).resolves.toBe(false);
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

      await service.check(ORG);

      await expect(
        service.connection(ORG).then(sessionOf),
      ).resolves.toMatchObject({
        organisation: "Northwind Traders",
        role: "admin",
      });
      await expect(
        (await boot()).service.connection(ORG).then(sessionOf),
      ).resolves.toMatchObject({
        organisation: "Northwind Traders",
        role: "admin",
      });
    });

    it("never calls the server on its own, even 30 s after the last call", async () => {
      const { service, server } = await connectedThenRelaunched();
      await service.check(ORG);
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
      const token = (await service.connection(ORG).then(sessionOf))?.token;
      const heard = announced(events);

      await service.disconnect(ORG);

      expect(heard).toEqual(["solo"]);
      await expect(service.connections().then(isConnected)).resolves.toBe(
        false,
      );
      expect(await service.connection(ORG).then(linkOf)).toBe("unchecked");
      await vi.waitFor(() => {
        expect(server.calls.at(-1)).toBe(`signOut ${String(token)}`);
      });
      await expect(
        (await boot()).service.connections().then(isConnected),
      ).resolves.toBe(false);
    });

    it("goes back to solo before the server answers the sign-out", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      server.hold("signOut");

      await service.disconnect(ORG);

      await expect(service.connections().then(isConnected)).resolves.toBe(
        false,
      );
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

        await expect(service.disconnect(ORG)).resolves.toBeUndefined();

        await vi.waitFor(() => {
          expect(server.calls.at(-1)).toMatch(/^signOut /);
        });
        await expect(service.connections().then(isConnected)).resolves.toBe(
          false,
        );
      },
    );

    it("stays connected, and fails, when the keychain does not forget the session", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      server.calls.length = 0;
      await chmod(directory, 0o500);

      try {
        await expect(service.disconnect(ORG)).rejects.toThrow(/EACCES/u);
      } finally {
        await chmod(directory, 0o700);
      }

      await expect(service.connections().then(isConnected)).resolves.toBe(true);
      expect(server.calls).toEqual([]);
    });

    it("does nothing while the app is solo", async () => {
      const { service, server, events } = await boot();
      const heard = announced(events);

      await service.disconnect(ORG);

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

      await service.disconnect(ORG);
      answer({
        ok: true,
        value: {
          organisation: "Northwind",
          organisationId: ORG,
          documents: null,
          memberId: memberIdOf("alex@northwind.dev"),
          email: "alex@northwind.dev",
          role: "member",
        },
      });

      await expect(connecting).rejects.toThrow(ServerSessionEndedException);
      await expect(service.connections().then(isConnected)).resolves.toBe(
        false,
      );
      await expect(
        (await boot()).service.connections().then(isConnected),
      ).resolves.toBe(false);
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

        const disconnecting = service.disconnect(ORG);
        writing.release();
        await disconnecting;

        await connecting.catch(() => undefined);
        await expect(service.connections().then(isConnected)).resolves.toBe(
          false,
        );
        await expect(
          (await boot()).service.connections().then(isConnected),
        ).resolves.toBe(false);
      },
    );

    it("leaves no session in the keychain when it comes while a check writes the refreshed one", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ organisation: "Contoso" });
      const writing = cipher.hold();
      const checking = service.check(ORG);
      await writing.reached;

      const disconnecting = service.disconnect(ORG);
      writing.release();
      await disconnecting;
      await checking;

      await expect(service.connections().then(isConnected)).resolves.toBe(
        false,
      );
      await expect(
        (await boot()).service.connections().then(isConnected),
      ).resolves.toBe(false);
    });
  });

  describe("the devices", () => {
    it("checks the server once in this launch before the first call", async () => {
      await (await boot()).service.connect(CONNECT_INPUT);
      const { service, server } = await boot();

      const devices = await service.listDevices(ORG);
      await service.listDevices(ORG);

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

      await service.signOutDevice({ orgId: ORG, deviceId: "mac-mini" });
      await service.signOutDevice({ orgId: ORG, deviceId: "mac-mini" });

      await expect(service.listDevices(ORG)).resolves.toMatchObject([
        { current: true },
      ]);
    });

    it("says there were too many attempts, and keeps the link reachable, when the server is busy", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      server.busy.add("listDevices");

      await expect(service.listDevices(ORG)).rejects.toThrow(
        ServerTooManyAttemptsException,
      );
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("says the server is unreachable, and calls the link so, when a call gets no answer", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);
      await script({ answers: "unreachable" });

      await expect(service.listDevices(ORG)).rejects.toThrow(
        ServerUnreachableException,
      );
      expect(await service.connection(ORG).then(linkOf)).toBe("unreachable");

      await script();
      await service.listDevices(ORG);
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("says the session ended, and goes back to solo, when a call is no longer authorized", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);
      await script({ session: "revoked" });

      await expect(
        service.signOutDevice({ orgId: ORG, deviceId: "mac-mini" }),
      ).rejects.toThrow(ServerSessionEndedException);
      await expect(service.connections().then(isConnected)).resolves.toBe(
        false,
      );
    });

    it("says the session ended, without calling the server, while the app is solo", async () => {
      const { service, server } = await boot();

      await expect(service.listDevices(ORG)).rejects.toThrow(
        ServerSessionEndedException,
      );
      expect(server.calls).toEqual([]);
    });
  });

  describe("the compatibility verdict", () => {
    it("is null while the versions go together", async () => {
      const { service } = await connectedThenRelaunched();

      await service.check(ORG);

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toBeNull();
    });

    it("says the app is too old once a check reads a higher app floor, without asking who holds the session", async () => {
      const { service, server } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });

      await service.check(ORG);

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toEqual({
        outdated: "app",
        version: "0.1.0",
        neededVersion: "0.4.0",
      });
      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
      ]);
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("says the server is too old once a check reads a lower server protocol", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ protocol: 0, release: "0.0.9" });

      await service.check(ORG);

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toEqual({
        outdated: "server",
        version: "0.0.9",
        neededVersion: "0.1.0",
      });
    });

    it("holds while a later check gets no answer", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await service.check(ORG);

      await script({ answers: "unreachable" });
      await service.check(ORG);

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toMatchObject({
        outdated: "app",
      });
      expect(await service.connection(ORG).then(linkOf)).toBe("unreachable");
    });

    it("never comes from a compatibility answer the app cannot read", async () => {
      const { service } = await connectedThenRelaunched();
      await writeFile(scriptFile, JSON.stringify({ answers: "ok" }));

      await service.check(ORG);

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toBeNull();
      expect(await service.connection(ORG).then(linkOf)).toBe("unreachable");
    });

    it("lifts once a check reads compatible versions again", async () => {
      const { service } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await service.check(ORG);

      await script();
      await service.check(ORG);

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toBeNull();
    });

    it("refuses every call without calling the server", async () => {
      const { service, server } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await service.check(ORG);
      server.calls.length = 0;

      await expect(service.listDevices(ORG)).rejects.toThrow(
        ServerAppTooOldException,
      );
      await script({ protocol: 0, release: "0.0.9" });
      await service.check(ORG);
      server.calls.length = 0;
      await expect(
        service.signOutDevice({ orgId: ORG, deviceId: "mac-mini" }),
      ).rejects.toThrow(ServerTooOldException);
      expect(server.calls).toEqual([]);
    });

    it("is refused before the first call of a launch whose first check finds it", async () => {
      await (await boot()).service.connect(CONNECT_INPUT);
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      const { service, server } = await boot();

      await expect(service.listDevices(ORG)).rejects.toThrow(
        ServerAppTooOldException,
      );
      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
      ]);
    });

    it("holds after a relaunch whose first check gets no answer", async () => {
      const { service: before } = await connectedThenRelaunched();
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });
      await before.check(ORG);
      await script({ answers: "unreachable" });

      const { service, server } = await boot();

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toEqual({
        outdated: "app",
        version: "0.1.0",
        neededVersion: "0.4.0",
      });
      await service.check(ORG);
      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toMatchObject({
        outdated: "app",
      });
      expect(await service.connection(ORG).then(linkOf)).toBe("unreachable");
      await expect(service.listDevices(ORG)).rejects.toThrow(
        ServerAppTooOldException,
      );
      expect(server.calls).toEqual([
        "compatibility https://verdikt.northwind.dev",
      ]);
    });

    it("lifts after a relaunch once a check reads compatible versions, and stays lifted", async () => {
      const { service: before } = await connectedThenRelaunched();
      await script({ protocol: 0, release: "0.0.9" });
      await before.check(ORG);
      await script();

      const { service } = await boot();
      await service.check(ORG);

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toBeNull();
      await expect(
        (await boot()).service.connection(ORG).then(incompatibilityOf),
      ).resolves.toBeNull();
    });

    it("holds in memory only when the keychain does not keep it", async () => {
      const { service } = await connectedThenRelaunched();
      await service.connection(ORG).then(sessionOf);
      cipher.answers = false;
      await script({ appFloor: { protocol: 2, release: "0.4.0" } });

      await service.check(ORG);

      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toMatchObject({
        outdated: "app",
      });
      cipher.answers = true;
      await expect(
        (await boot()).service.connection(ORG).then(incompatibilityOf),
      ).resolves.toBeNull();
    });

    it("forgets a session kept before the server named its organisation", async () => {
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

      await expect(service.connections()).resolves.toEqual([]);
    });
  });

  it("refuses a server that names no organisation, and signs its token out", async () => {
    await script({ organisationId: null });
    const { service, server } = await boot();

    await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
      ServerTooOldException,
    );

    expect(server.calls.at(-1)).toMatch(/^signOut /);
    await expect(service.connections()).resolves.toEqual([]);
  });

  it("learns the member the server names at the next check", async () => {
    const membership = {
      organisationId: FAKE_ORGANISATION_ID,
      memberId: memberIdOf("alex@northwind.dev"),
    };
    await (await boot()).service.connect(CONNECT_INPUT);
    const { service } = await boot();

    await service.check(ORG);

    await expect(service.membership(ORG)).resolves.toEqual(membership);
  });

  describe("an answer that comes back after the session changed", () => {
    it("leaves the new session in the keychain when the old check is told it is no longer authorized", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "me",
        (running) => running.check(ORG),
      );

      answer({ ok: false, failure: "unauthorized" });

      await expect(inFlight).resolves.toBeUndefined();
      await expect(
        service.connection(ORG).then(sessionOf),
      ).resolves.toMatchObject({
        organisation: "Contoso",
      });
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
      await expect(keptOrganisation()).resolves.toBe("Contoso");
    });

    it("does not put the old session back when the old check is answered", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "me",
        (running) => running.check(ORG),
      );

      answer({
        ok: true,
        value: {
          organisation: "Northwind",
          organisationId: ORG,
          documents: null,
          memberId: memberIdOf("alex@northwind.dev"),
          email: "alex@northwind.dev",
          role: "admin",
        },
      });

      await inFlight;
      await expect(
        service.connection(ORG).then(sessionOf),
      ).resolves.toMatchObject({
        organisation: "Contoso",
        role: "member",
      });
      await expect(keptOrganisation()).resolves.toBe("Contoso");
    });

    it("does not call the new session unreachable when the old check gets no answer", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "me",
        (running) => running.check(ORG),
      );

      answer({ ok: false, failure: "unreachable" });

      await inFlight;
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("checks the new session instead of joining the old check still in flight", async () => {
      const { service, server, inFlight, answer } =
        await revokedThenReconnectedWhile("me", (running) =>
          running.check(ORG),
        );
      server.calls.length = 0;

      await service.check(ORG);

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
        (running) => running.listDevices(ORG),
      );

      answer({ ok: false, failure: "unauthorized" });

      await expect(inFlight).rejects.toThrow(ServerSessionEndedException);
      await expect(keptOrganisation()).resolves.toBe("Contoso");
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("does not block the new session when the old check reads versions that do not go together", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "compatibility",
        (running) => running.check(ORG),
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
      await expect(
        service.connection(ORG).then(incompatibilityOf),
      ).resolves.toBeNull();
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("leaves the new session's link alone when the old call gets no answer", async () => {
      const { service, inFlight, answer } = await revokedThenReconnectedWhile(
        "listDevices",
        (running) => running.listDevices(ORG),
      );

      answer({ ok: false, failure: "unreachable" });

      await expect(inFlight).rejects.toThrow(ServerUnreachableException);
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });
  });

  describe("several organisations (ADR-0183)", () => {
    const CONTOSO = {
      organisationId: "0193f5a0-7c1e-7a00-8000-00000000c050",
      organisation: "Contoso",
    };
    const CONTOSO_INPUT = { ...CONNECT_INPUT, server: "verdikt.contoso.dev" };

    async function bothConnected(): Promise<BootedServer> {
      const booted = await boot();
      booted.server.organisations.set("https://verdikt.contoso.dev", CONTOSO);
      await booted.service.connect(CONNECT_INPUT);
      await booted.service.connect(CONTOSO_INPUT);
      return booted;
    }

    it("says a session stays unreadable beside the one that signed in, until the keychain reads them all", async () => {
      await (await boot()).service.connect(CONNECT_INPUT);
      const { service, server } = await boot();
      server.organisations.set("https://verdikt.contoso.dev", CONTOSO);
      const reading = vi.spyOn(cipher, "decrypt").mockResolvedValueOnce(null);
      await service.connect(CONTOSO_INPUT);
      reading.mockResolvedValue(null);

      await expect(service.sessionState()).resolves.toBe("signed-in");
      await expect(service.hasUnreadableSession()).resolves.toBe(true);

      reading.mockRestore();
      await expect(service.hasUnreadableSession()).resolves.toBe(false);
      await expect(service.connections()).resolves.toHaveLength(2);
    });

    it("says no session is unreadable before Connect, nor once every session was read", async () => {
      const { service } = await boot();
      await expect(service.hasUnreadableSession()).resolves.toBe(false);

      await service.connect(CONNECT_INPUT);

      await expect(service.hasUnreadableSession()).resolves.toBe(false);
    });

    it("keeps one connection per organisation, and finds both after a relaunch", async () => {
      await bothConnected();

      const { service } = await boot();

      const connections = await service.connections();
      expect(
        connections.map(({ orgId, session }) => [orgId, session.organisation]),
      ).toEqual([
        [ORG, "Northwind"],
        [CONTOSO.organisationId, "Contoso"],
      ]);
    });

    it("names both organisations it was signed out of at once", async () => {
      const { service, module } = await bothConnected();
      await script({ session: "revoked" });

      await Promise.allSettled([
        service.check(ORG),
        service.check(CONTOSO.organisationId),
      ]);

      const named = await signedOutOrganisationsOf(module);
      expect(named.map(({ name }) => name).toSorted()).toEqual([
        "Contoso",
        "Northwind",
      ]);
    });

    it("no longer names one the user left after signing in to it again", async () => {
      const { service, module } = await bothConnected();
      await script({ session: "revoked" });
      await service.check(ORG).catch(() => null);
      await script();
      await service.connect(CONNECT_INPUT);
      await expect(signedOutOrganisationsOf(module)).resolves.toEqual([]);

      await service.disconnect(ORG);

      await expect(signedOutOrganisationsOf(module)).resolves.toEqual([]);
    });

    it("calls none signed out while a session cannot be read", async () => {
      const { service } = await bothConnected();
      await script({ session: "revoked" });
      await service.check(ORG).catch(() => null);
      const relaunched = await boot();
      vi.spyOn(cipher, "decrypt").mockResolvedValue(null);

      await expect(
        signedOutOrganisationsOf(relaunched.module),
      ).resolves.toEqual([]);
    });

    it("replaces only the session of the organisation connected again", async () => {
      const { service, server } = await bothConnected();
      const contoso = await service.connection(CONTOSO.organisationId);

      await service.connect(CONNECT_INPUT);

      await expect(service.connection(CONTOSO.organisationId)).resolves.toEqual(
        contoso,
      );
      expect(server.calls.filter((call) => call.startsWith("signOut"))).toEqual(
        [expect.stringMatching(/^signOut /)],
      );
      await expect(service.connections()).resolves.toHaveLength(2);
    });

    it("refuses a known server that now answers for another organisation", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      server.organisations.set("https://verdikt.northwind.dev", CONTOSO);

      await expect(service.connect(CONNECT_INPUT)).rejects.toThrow(
        ServerOriginTakenException,
      );

      expect(server.calls.at(-1)).toMatch(/^signOut /);
      await expect(service.connections()).resolves.toMatchObject([
        { orgId: ORG },
      ]);
    });

    it("ends at a check the session of a server that now answers for another organisation, and keeps the other one", async () => {
      const { service, server } = await bothConnected();
      server.organisations.set("https://verdikt.northwind.dev", {
        organisationId: "0193f5a0-7c1e-7a00-8000-00000000fab0",
        organisation: "Fabrikam",
      });

      await service.check(ORG);

      expect(server.calls.at(-1)).toMatch(/^signOut /);
      await expect(service.connections()).resolves.toMatchObject([
        { orgId: CONTOSO.organisationId, session: { organisation: "Contoso" } },
      ]);
      await expect((await boot()).service.connections()).resolves.toMatchObject(
        [{ orgId: CONTOSO.organisationId }],
      );
    });

    it("keeps the first organisation connected when Connect joins another one", async () => {
      const { module, service, server } = await boot();
      server.organisations.set("https://verdikt.contoso.dev", CONTOSO);
      await service.connect(CONNECT_INPUT);

      await module
        .get(CommandBus)
        .execute(new ConnectServerCommand(CONTOSO_INPUT));

      await expect(
        service.connections().then((kept) => kept.map(({ orgId }) => orgId)),
      ).resolves.toEqual([ORG, CONTOSO.organisationId]);
    });

    it("ends the session the server no longer authorises, and keeps the other one", async () => {
      const { service, server } = await bothConnected();
      server.revoked.add("https://verdikt.northwind.dev");

      await expect(service.listDevices(ORG)).rejects.toThrow(
        ServerSessionEndedException,
      );

      await expect(service.connections()).resolves.toMatchObject([
        { orgId: CONTOSO.organisationId },
      ]);
      await expect((await boot()).service.connections()).resolves.toMatchObject(
        [{ orgId: CONTOSO.organisationId }],
      );
    });
  });

  describe("the insights", () => {
    const ASK = {
      orgId: ORG,
      send: (insights, session) => insights.filters(session),
      refusals: {
        forbidden: () => new ServerNotAllowedException("not allowed"),
      },
    } satisfies Parameters<ServerService["callInsights"]>[0];

    it("asks a server that offers them, as the signed-in member", async () => {
      await script({ features: ["insights"] });
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);

      await expect(service.callInsights(ASK)).rejects.toThrow(
        ServerNotAllowedException,
      );
    });

    it("says a server that does not offer them is too old, until it is upgraded", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      const asked = vi.spyOn(server.insights, "filters");

      await expect(service.callInsights(ASK)).rejects.toThrow(
        ServerTooOldException,
      );
      expect(asked).not.toHaveBeenCalled();

      await script({ features: ["insights"] });
      await expect(service.callInsights(ASK)).rejects.toThrow(
        ServerNotAllowedException,
      );
    });

    it("says a server it never reached in this launch is unreachable, not too old", async () => {
      await script({ features: ["insights"] });
      const { service } = await connectedThenRelaunched();
      await script({ features: ["insights"], answers: "unreachable" });

      await expect(service.callInsights(ASK)).rejects.toThrow(
        ServerUnreachableException,
      );
    });
  });

  describe("the skill uses", () => {
    it("says the session ended while this device holds no connection to the organisation", async () => {
      const { service } = await boot();

      await expect(appended(service, [FIRST])).rejects.toThrow(
        ServerSessionEndedException,
      );
    });

    it("says how many uses the server kept, and keeps a replayed one once", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);

      await expect(appended(service, [FIRST, SECOND])).resolves.toEqual({
        stored: 2,
        unfit: [],
      });
      await expect(appended(service, [SECOND])).resolves.toEqual({
        stored: 0,
        unfit: [],
      });
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("names the uses the server would refuse, without sending them, and sends the rest", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);

      await expect(
        appended(service, [{ ...FIRST, effort: "x".repeat(33) }, SECOND]),
      ).resolves.toEqual({ stored: 1, unfit: [FIRST.id] });
      await expect(appended(service, [FIRST])).resolves.toEqual({
        stored: 1,
        unfit: [],
      });
    });

    it("says the server refused a batch it does not take, and stays reachable", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      vi.spyOn(server.skillUses, "append").mockResolvedValue({
        ok: false,
        failure: "refused",
        reason: "invalid",
      });

      await expect(appended(service, [FIRST])).rejects.toThrow(
        ServerSkillUsesRefusedException,
      );
      expect(await service.connection(ORG).then(linkOf)).toBe("reachable");
    });

    it("says the server is unreachable when it does not answer", async () => {
      const { service } = await boot();
      await service.connect(CONNECT_INPUT);
      await script({ answers: "unreachable" });

      await expect(appended(service, [FIRST])).rejects.toThrow(
        ServerUnreachableException,
      );
      expect(await service.connection(ORG).then(linkOf)).toBe("unreachable");
    });

    it("says how many flow step starts the server kept, and refuses a batch the server does not take", async () => {
      const { service, server } = await boot();
      await service.connect(CONNECT_INPUT);
      const start = {
        id: "0193a0c2-7b1e-7c3a-9f00-000000000021",
        at: "2026-12-06T09:40:00.000Z",
        flow: "ship",
        flowLevel: "project",
        run: "0193a0c2-7b1e-7c3a-9f00-0000000000f1",
        task: "task-1",
        step: 1,
        steps: 2,
        repo: null,
      };

      await expect(startsAppended(service, [start])).resolves.toEqual({
        stored: 1,
        unfit: [],
      });
      vi.spyOn(server.skillUses, "appendFlowStepStarts").mockResolvedValue({
        ok: false,
        failure: "refused",
        reason: "invalid",
      });
      await expect(startsAppended(service, [start])).rejects.toThrow(
        ServerSkillUsesRefusedException,
      );
    });
  });
});
