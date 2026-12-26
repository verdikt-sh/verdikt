import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestingModule } from "@nestjs/testing";
import { SessionSecretService } from "@repo/core/modules/server/services/session-secret/session-secret.service";
import {
  bootServerService,
  keepSessionSecret,
  keptSecretNames,
  keptSessionSecret,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import { StubCipher } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const KEPT_SESSION = {
  origin: "https://verdikt.northwind.dev",
  host: "verdikt.northwind.dev",
  token: "kept-token",
  organisation: "Northwind",
  email: "alex@northwind.dev",
  role: "member" as const,
  incompatibility: null,
  organisationId: NORTHWIND,
  documents: null,
  memberId: "0193f5a0-7c1e-7a00-8000-0000000000a1",
};

async function keptCipher(directory: string): Promise<string> {
  const kept = await keptSessionSecret(directory);
  return Buffer.from(kept ?? "").toString("base64");
}

describe("SessionSecretService", () => {
  let directory: string;
  const modules: TestingModule[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-session-secret-"));
  });

  afterEach(async () => {
    await Promise.all(modules.splice(0).map((module) => module.close()));
    await rm(directory, { recursive: true, force: true });
  });

  async function boot(
    cipher = new StubCipher(),
  ): Promise<SessionSecretService> {
    const scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, JSON.stringify(SERVER_SCRIPT));
    const { module } = await bootServerService({
      directory,
      scriptFile,
      cipher,
    });
    modules.push(module);
    return module.get(SessionSecretService);
  }

  async function keptOrganisations(): Promise<string[]> {
    const read = await (await boot()).read();
    return read.state === "kept" ? [...read.kept.keys()] : [];
  }

  it("reads the single session of an older version once, keeps it under its organisation, then forgets the old secret", async () => {
    await keepSessionSecret(
      directory,
      JSON.stringify({
        v: 4,
        value: {
          ...KEPT_SESSION,
          pluginRepository: "northwind/agent-skills",
        },
      }),
    );
    const secrets = await boot();

    const read = await secrets.read();

    const { incompatibility, ...session } = KEPT_SESSION;
    expect(read).toEqual({
      state: "kept",
      kept: new Map([[NORTHWIND, { session, incompatibility }]]),
      recovered: false,
    });
    await expect(keptSecretNames(directory)).resolves.toEqual([
      "server-sessions",
    ]);
    expect(JSON.parse((await keptSessionSecret(directory)) ?? "")).toEqual({
      v: 7,
      value: { [NORTHWIND]: KEPT_SESSION },
    });
  });

  it("keeps a second organisation beside the first, and forgets one alone", async () => {
    const secrets = await boot();
    const contoso = "0193f5a0-7c1e-7a00-8000-000000000002";
    const { incompatibility, ...session } = KEPT_SESSION;
    const always = { current: () => true, onKept: null };

    await secrets.write({
      orgId: NORTHWIND,
      kept: { session, incompatibility },
      ...always,
    });
    await secrets.write({
      orgId: contoso,
      kept: {
        session: { ...session, organisationId: contoso },
        incompatibility,
      },
      ...always,
    });
    await secrets.forget(NORTHWIND);

    const read = await secrets.read();
    expect(read.state === "kept" ? [...read.kept.keys()] : []).toEqual([
      contoso,
    ]);
  });

  it("writes back no session whose connection goes as soon as it is forgotten", async () => {
    const { incompatibility, ...session } = KEPT_SESSION;
    const secrets = await boot();
    const refreshed = {
      orgId: NORTHWIND,
      kept: { session, incompatibility },
      onKept: null,
    };
    await secrets.write({ ...refreshed, current: () => true });
    let connected = true;

    const forgotten = (async () => {
      await secrets.forget(NORTHWIND);
      connected = false;
    })();
    const written = secrets.write({ ...refreshed, current: () => connected });
    await forgotten;

    await expect(written).resolves.toBe("dropped");
    await expect(keptOrganisations()).resolves.toEqual([]);
  });

  describe("while the keychain cannot read the sessions it keeps (ADR-0172)", () => {
    const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";
    const { incompatibility, ...session } = KEPT_SESSION;

    function kept(orgId: string) {
      return {
        orgId,
        kept: {
          session: { ...session, organisationId: orgId },
          incompatibility,
        },
        current: () => true,
        onKept: null,
      };
    }

    async function relaunchedOverNorthwind(): Promise<{
      cipher: StubCipher;
      secrets: SessionSecretService;
    }> {
      await (await boot()).write(kept(NORTHWIND));
      const cipher = new StubCipher();
      return { cipher, secrets: await boot(cipher) };
    }

    it("keeps a new session beside the one it reads at last, once the keychain works", async () => {
      const { cipher, secrets } = await relaunchedOverNorthwind();
      vi.spyOn(cipher, "decrypt").mockResolvedValueOnce(null);

      await expect(secrets.write(kept(CONTOSO))).resolves.toBe("kept");

      await expect(keptOrganisations()).resolves.toEqual([NORTHWIND, CONTOSO]);
    });

    it("keeps no new session over the one it cannot read, while the keychain does not work", async () => {
      const { cipher, secrets } = await relaunchedOverNorthwind();
      const reading = vi.spyOn(cipher, "decrypt").mockResolvedValue(null);

      await expect(secrets.write(kept(CONTOSO))).resolves.toBe("unkept");

      reading.mockRestore();
      await expect(keptOrganisations()).resolves.toEqual([NORTHWIND]);
    });

    it("forgets no organisation after a write that failed, once the keychain answers again", async () => {
      await (await boot()).write(kept(CONTOSO));
      const { cipher, secrets } = await relaunchedOverNorthwind();
      cipher.answers = false;
      await expect(secrets.write(kept(NORTHWIND))).resolves.toBe("unkept");
      cipher.answers = true;
      await secrets.read();

      await expect(secrets.write(kept(NORTHWIND))).resolves.toBe("kept");

      await expect(keptOrganisations()).resolves.toEqual([CONTOSO, NORTHWIND]);
    });

    it("replaces a session a working keychain can never read", async () => {
      const { cipher, secrets } = await relaunchedOverNorthwind();
      const decrypt = cipher.decrypt.bind(cipher);
      const lost = await keptCipher(directory);
      vi.spyOn(cipher, "decrypt").mockImplementation((text) =>
        text === lost ? Promise.resolve(null) : decrypt(text),
      );

      await expect(secrets.write(kept(CONTOSO))).resolves.toBe("kept");

      await expect(keptOrganisations()).resolves.toEqual([CONTOSO]);
    });

    it("forgets one organisation alone, once the keychain works", async () => {
      await (await boot()).write(kept(CONTOSO));
      const { cipher, secrets } = await relaunchedOverNorthwind();
      vi.spyOn(cipher, "decrypt").mockResolvedValueOnce(null);

      await secrets.forget(NORTHWIND);

      await expect(keptOrganisations()).resolves.toEqual([CONTOSO]);
    });
  });
});
