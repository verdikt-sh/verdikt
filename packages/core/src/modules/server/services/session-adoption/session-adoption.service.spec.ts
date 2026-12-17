import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestingModule } from "@nestjs/testing";
import {
  FAKE_ORGANISATION_ID,
  type FakeServerScriptInput,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { ServerOtherMemberException } from "@repo/core/modules/server/domain/server/server.exceptions";
import type {
  HolderSource,
  ServerService,
} from "@repo/core/modules/server/server.service";
import {
  type BootedServer,
  bootServerService,
  CONNECT_INPUT,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import { StubCipher } from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = FAKE_ORGANISATION_ID;
const ALEX = memberIdOf(CONNECT_INPUT.email);

const SAM = {
  email: "sam@northwind.dev",
  password: "staple-battery",
  role: "member",
} as const;

const AS_SAM = { ...CONNECT_INPUT, email: SAM.email, password: SAM.password };

const ALEX_IN_THE_DIRECTORY = {
  id: ALEX,
  name: "Alex Martin",
  email: CONNECT_INPUT.email,
  role: "member",
  deviceCount: 1,
} as const;

function holding(...memberIds: string[]): HolderSource {
  return { holdersOf: () => Promise.resolve(memberIds) };
}

async function refusalOf(
  attempt: Promise<unknown>,
): Promise<ServerOtherMemberException> {
  const error: unknown = await attempt.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(ServerOtherMemberException);
  return error as ServerOtherMemberException;
}

async function tokenOf(service: ServerService): Promise<string | null> {
  return (await service.connection(ORG))?.session.token ?? null;
}

describe("SessionAdoptionService, through ServerService.adopt", () => {
  let directory: string;
  let scriptFile: string;
  let cipher: StubCipher;
  const modules: TestingModule[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-adoption-"));
    scriptFile = join(directory, "test-server.json");
    cipher = new StubCipher();
    await script({ accounts: [...SERVER_SCRIPT.accounts, SAM] });
  });

  afterEach(async () => {
    await Promise.all(modules.splice(0).map((module) => module.close()));
    await rm(directory, { recursive: true, force: true });
  });

  async function script(
    changes: Partial<FakeServerScriptInput>,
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

  async function heldThenEnded(): Promise<BootedServer> {
    await script({
      accounts: [...SERVER_SCRIPT.accounts, SAM],
      members: [ALEX_IN_THE_DIRECTORY],
    });
    const booted = await boot();
    await booted.service.connect(CONNECT_INPUT);
    await vi.waitFor(async () => {
      await expect(booted.service.memberNames(ORG)).resolves.toEqual(
        new Map([[ALEX, "Alex Martin"]]),
      );
    });
    await booted.service.disconnect(ORG);
    booted.service.answerHoldersWith(holding(ALEX));
    return booted;
  }

  it("lets the same member sign in again, and signs the session it replaces out", async () => {
    const { service, server } = await boot();
    service.answerHoldersWith(holding(ALEX));
    await service.connect(CONNECT_INPUT);
    const replaced = await tokenOf(service);

    await service.connect(CONNECT_INPUT);

    await vi.waitFor(() => {
      expect(server.calls.at(-1)).toBe(`signOut ${String(replaced)}`);
    });
    await expect(tokenOf(service)).resolves.not.toBe(replaced);
  });

  it("refuses another member while the Holder's session is open, and leaves that session alone", async () => {
    const { service, server } = await boot();
    await service.connect(CONNECT_INPUT);
    const kept = await tokenOf(service);

    const refusal = await refusalOf(service.connect(AS_SAM));

    expect(refusal.metadata).toEqual({
      orgId: ORG,
      organisation: "Northwind",
      name: null,
      email: CONNECT_INPUT.email,
    });
    expect(refusal.isMetadataPublic).toBe(true);
    await expect(tokenOf(service)).resolves.toBe(kept);
    expect(server.calls.at(-1)).toMatch(/^signOut /);
    expect(server.calls.at(-1)).not.toBe(`signOut ${String(kept)}`);
    await expect(service.connection(ORG)).resolves.toMatchObject({
      session: { email: CONNECT_INPUT.email },
    });
  });

  it("refuses another member after the Holder's session ended, naming the Holder from the directory", async () => {
    const { service } = await heldThenEnded();

    const refusal = await refusalOf(service.connect(AS_SAM));

    expect(refusal.metadata).toEqual({
      orgId: ORG,
      organisation: "Northwind",
      name: "Alex Martin",
      email: CONNECT_INPUT.email,
    });
    await expect(service.connection(ORG)).resolves.toBeNull();
  });

  it("names no one when the directory never heard of the Holder", async () => {
    const { service } = await boot();
    service.answerHoldersWith(holding(ALEX));

    const refusal = await refusalOf(service.connect(AS_SAM));

    expect(refusal.metadata).toEqual({
      orgId: ORG,
      organisation: "Northwind",
      name: null,
      email: null,
    });
  });

  it("lets the Holder back in after their session ended", async () => {
    const { service } = await heldThenEnded();

    await service.connect(CONNECT_INPUT);

    await expect(service.connection(ORG)).resolves.toMatchObject({
      session: { email: CONNECT_INPUT.email },
    });
  });

  it("lets another member in once this Mac holds nothing of the organisation", async () => {
    const { service } = await heldThenEnded();
    service.answerHoldersWith(holding());

    await service.connect(AS_SAM);

    await expect(service.connection(ORG)).resolves.toMatchObject({
      session: { email: SAM.email },
    });
  });

  it("lets a member in when several members hold the organisation and they are one of them", async () => {
    const { service } = await boot();
    service.answerHoldersWith(holding(ALEX, memberIdOf(SAM.email)));

    await service.connect(AS_SAM);

    await expect(service.connection(ORG)).resolves.toMatchObject({
      session: { email: SAM.email },
    });
  });

  it("does not compare a session whose server names no member", async () => {
    const { service, server } = await boot();
    service.answerHoldersWith(holding(ALEX));
    const me = server.me.bind(server);
    vi.spyOn(server, "me").mockImplementation(async (key) => {
      const answer = await me(key);
      return answer.ok
        ? { ok: true, value: { ...answer.value, memberId: null } }
        : answer;
    });

    await service.connect(AS_SAM);

    await expect(service.connection(ORG)).resolves.toMatchObject({
      session: { email: SAM.email, memberId: null },
    });
  });
});
