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
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const VERSION_4_SESSION = {
  origin: "https://verdikt.northwind.dev",
  host: "verdikt.northwind.dev",
  token: "kept-token",
  organisation: "Northwind",
  email: "alex@northwind.dev",
  role: "member" as const,
  incompatibility: null,
  organisationId: NORTHWIND,
  pluginRepository: null,
  documents: null,
  memberId: "0193f5a0-7c1e-7a00-8000-0000000000a1",
};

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

  async function boot(): Promise<SessionSecretService> {
    const scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, JSON.stringify(SERVER_SCRIPT));
    const { module } = await bootServerService({
      directory,
      scriptFile,
      cipher: new StubCipher(),
    });
    modules.push(module);
    return module.get(SessionSecretService);
  }

  it("reads the single session of an older version once, keeps it under its organisation, then forgets the old secret", async () => {
    await keepSessionSecret(
      directory,
      JSON.stringify({ v: 4, value: VERSION_4_SESSION }),
    );
    const secrets = await boot();

    const read = await secrets.read();

    const { incompatibility, ...session } = VERSION_4_SESSION;
    expect(read).toEqual({
      state: "kept",
      kept: new Map([[NORTHWIND, { session, incompatibility }]]),
      recovered: false,
    });
    await expect(keptSecretNames(directory)).resolves.toEqual([
      "server-sessions",
    ]);
    expect(JSON.parse((await keptSessionSecret(directory)) ?? "")).toEqual({
      v: 6,
      value: { [NORTHWIND]: VERSION_4_SESSION },
    });
  });

  it("keeps a second organisation beside the first, and forgets one alone", async () => {
    const secrets = await boot();
    const contoso = "0193f5a0-7c1e-7a00-8000-000000000002";
    const { incompatibility, ...session } = VERSION_4_SESSION;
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
});
