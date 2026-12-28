import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ServerApiPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ADMIN = { email: "ada@northwind.dev", password: "correct-horse" };
const MEMBER = { email: "mia@northwind.dev", password: "correct-horse" };

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.8.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: ["server-update"],
  accounts: [
    { ...ADMIN, role: "admin" },
    { ...MEMBER, role: "member" },
  ],
  serverUpdate: {
    way: "compose",
    appVersions: [
      { version: "0.7.0", devices: 2 },
      { version: null, devices: 1 },
    ],
  },
};

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the updates half of the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let api: ServerApiPort;
    let origin: string;

    async function reached(
      serverUpdate: FakeServerScriptInput["serverUpdate"],
    ): Promise<void> {
      const file = join(directory, "test-server.json");
      await writeFile(file, JSON.stringify({ ...SCRIPT, serverUpdate }));
      const server = await reach(file);
      api = server.api();
      origin = server.origin;
    }

    async function signedIn(account: typeof ADMIN): Promise<SessionKey> {
      const answer = await api.signIn(origin, {
        ...account,
        deviceName: "MacBook Pro",
        appVersion: "0.8.0",
      });
      if (!answer.ok) throw new Error("the sign-in was refused");
      return { origin, token: answer.value.token };
    }

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
      await reached(SCRIPT.serverUpdate);
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("tells an admin how the server updates itself, and starts the update", async () => {
      const session = await signedIn(ADMIN);

      await expect(api.updates.read(session)).resolves.toEqual({
        ok: true,
        value: {
          version: "0.8.0",
          way: "compose",
          run: null,
          appVersions: SCRIPT.serverUpdate?.appVersions,
        },
      });
      await expect(api.updates.start(session, "0.9.0")).resolves.toEqual({
        ok: true,
        value: null,
      });
      await expect(api.updates.read(session)).resolves.toMatchObject({
        value: { run: { version: "0.9.0", state: "updating", failure: null } },
      });
    });

    it("refuses a member", async () => {
      const session = await signedIn(MEMBER);
      const forbidden = { ok: false, failure: "refused", reason: "forbidden" };

      await expect(api.updates.read(session)).resolves.toEqual(forbidden);
      await expect(api.updates.start(session, "0.9.0")).resolves.toEqual(
        forbidden,
      );
    });

    it.each([
      "not-offered",
      "version-refused",
      "running",
      "not-allowed",
      "pinned",
      "other-image",
      "host-unreachable",
      "release-unread",
    ] as const)("passes on that the update is refused: %s", async (refusal) => {
      await reached({ way: "compose", refusal });
      const session = await signedIn(ADMIN);

      await expect(api.updates.start(session, "0.9.0")).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: refusal,
      });
    });
  },
);
