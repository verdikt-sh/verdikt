import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  LoadHourUpload,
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
  features: ["load"],
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  ],
};

const SIGN_IN = {
  email: "alex@northwind.dev",
  password: "correct-horse",
  deviceName: "MacBook Pro",
  appVersion: "0.1.0",
};

function hourRow(overrides: Partial<LoadHourUpload> = {}): LoadHourUpload {
  return {
    hour: "2026-12-07T11:00:00.000Z",
    subject: "task",
    subjectKey: "0190a3c2-7b1e-7c00-8000-0000000000d1",
    part: "script",
    repoName: "shop",
    repoRemote: "github.com/acme/shop",
    taskId: "0190a3c2-7b1e-7c00-8000-0000000000d1",
    cpuMedian: 12.5,
    cpuPeak: 80,
    memoryMedian: 6_000_000_000,
    memoryPeak: 7_000_000_000,
    minutes: 60,
    versions: ["0.5.0"],
    commits: ["abc123 feat/cart"],
    skills: ["review"],
    flows: ["ship"],
    machine: {
      chip: "Apple M3",
      cores: 8,
      memoryBytes: 17_179_869_184,
      os: "darwin",
      osVersion: "24.1.0",
    },
    ...overrides,
  };
}

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the load half of the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let api: ServerApiPort;
    let origin: string;
    let session: SessionKey;

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
      const file = join(directory, "test-server.json");
      await writeFile(file, JSON.stringify(SCRIPT));
      const reached = await reach(file);
      api = reached.api();
      origin = reached.origin;
      const signedIn = await api.signIn(origin, SIGN_IN);
      if (!signedIn.ok) throw new Error("the sign-in was refused");
      session = { origin, token: signedIn.value.token };
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("stores the hours it does not have yet and says how many", async () => {
      expect(
        await api.load.putHours(session, [hourRow(), hourRow({ part: "all" })]),
      ).toEqual({ ok: true, value: { stored: 2 } });
      expect(
        await api.load.putHours(session, [
          hourRow(),
          hourRow({ hour: "2026-12-07T12:00:00.000Z" }),
        ]),
      ).toEqual({ ok: true, value: { stored: 1 } });
    });

    it("stores nothing for an empty batch", async () => {
      expect(await api.load.putHours(session, [])).toEqual({
        ok: true,
        value: { stored: 0 },
      });
    });

    it("takes the answer of a device, yes then no", async () => {
      expect(await api.load.share(session, true)).toEqual({
        ok: true,
        value: null,
      });
      expect(await api.load.share(session, false)).toEqual({
        ok: true,
        value: null,
      });
    });

    it("answers unauthorized to a session it does not know", async () => {
      expect(
        await api.load.putHours({ origin, token: "not-a-session" }, [
          hourRow(),
        ]),
      ).toEqual({ ok: false, failure: "unauthorized" });
      expect(
        await api.load.share({ origin, token: "not-a-session" }, true),
      ).toEqual({ ok: false, failure: "unauthorized" });
    });
  },
);
