import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  FrictionUpload,
  ServerApiPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: ["frictions"],
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
    { email: "sam@northwind.dev", password: "battery-staple", role: "member" },
  ],
};

const SIGN_IN = {
  email: "alex@northwind.dev",
  password: "correct-horse",
  deviceName: "MacBook Pro",
  appVersion: "0.1.0",
};

const OTHER_SIGN_IN = {
  ...SIGN_IN,
  email: "sam@northwind.dev",
  password: "battery-staple",
};

function frictionOf(id: string, sentence: string): FrictionUpload {
  return {
    id,
    reportedAt: "2026-12-05T09:30:00.000Z",
    sentence,
    taskId: "0190a3c2-7b1e-7c00-8000-0000000000d1",
    sessionId: "0190a3c2-7b1e-7c00-9000-0000000000b1",
    repo: { name: "billing", remote: null },
    model: "claude-opus-4-1",
    claudeCodeVersion: "2.1.120",
    agent: "claude",
    agentVersion: "2.1.120",
  };
}

const FIRST = frictionOf(
  "0190a3c2-7b1e-7c00-8000-0000000000f1",
  "The test helper is undocumented.",
);
const SECOND = frictionOf(
  "0190a3c2-7b1e-7c00-8000-0000000000f2",
  "The lint rule blocks a license header.",
);

function storedOf(stored: number): unknown {
  return { ok: true, value: { stored } };
}

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the frictions half of the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let file: string;
    let api: ServerApiPort;
    let origin: string;
    let session: SessionKey;

    async function signIn(input: typeof SIGN_IN): Promise<SessionKey> {
      const signedIn = await api.signIn(origin, input);
      if (!signedIn.ok) throw new Error("the sign-in was refused");
      return { origin, token: signedIn.value.token };
    }

    async function script(changes: Partial<FakeServerScriptInput>) {
      await writeFile(file, JSON.stringify({ ...SCRIPT, ...changes }));
    }

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
      file = join(directory, "test-server.json");
      await script({});
      const reached = await reach(file);
      api = reached.api();
      origin = reached.origin;
      session = await signIn(SIGN_IN);
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("stores a report and counts the frictions it did not hold yet", async () => {
      expect(await api.frictions.report(session, [FIRST, SECOND])).toEqual(
        storedOf(2),
      );
      expect(await api.frictions.report(session, [FIRST, SECOND])).toEqual(
        storedOf(0),
      );
    });

    it("keeps the frictions of each member apart", async () => {
      await api.frictions.report(session, [FIRST]);
      const other = await signIn(OTHER_SIGN_IN);

      expect(await api.frictions.report(other, [FIRST, SECOND])).toEqual(
        storedOf(2),
      );
    });

    it("refuses a report the contract does not accept, and stores none of it", async () => {
      const unsaid = { ...SECOND, sentence: "" };

      expect(await api.frictions.report(session, [FIRST, unsaid])).toEqual({
        ok: false,
        failure: "refused",
        reason: "invalid",
      });
      expect(await api.frictions.report(session, [FIRST])).toEqual(storedOf(1));
    });

    it("refuses a session it does not know", async () => {
      expect(
        await api.frictions.report({ origin, token: "unknown" }, [FIRST]),
      ).toEqual({ ok: false, failure: "unauthorized" });
    });

    it("answers nothing while the server is out of reach", async () => {
      await script({ answers: "unreachable" });

      expect(await api.frictions.report(session, [FIRST])).toEqual({
        ok: false,
        failure: "unreachable",
      });
    });
  },
);
