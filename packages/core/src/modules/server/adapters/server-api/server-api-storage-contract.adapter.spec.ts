import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ServerApiPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  StoragePolicyChange,
  StorageBreakdown,
} from "@repo/core/modules/server/domain/server/server-storage.types";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { STORAGE_POLICIES_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PASSWORD = "correct-horse";

const ALEX = "member-alex";

const FORBIDDEN = { ok: false, failure: "refused", reason: "forbidden" };

const BREAKDOWN: StorageBreakdown = {
  byMember: [
    { memberId: ALEX, name: "Alex Martin", bytes: 3_000, count: 3 },
    { memberId: null, name: null, bytes: 1_200, count: 1 },
  ],
  byRepo: [{ repo: "billing", bytes: 4_200, count: 4 }],
  byTaskState: [{ state: "open", bytes: 4_200, count: 4 }],
};

const BEFORE = {
  keep: true,
  maxAgeDays: 90,
  afterArchiveDays: null,
  maxBytes: null,
  whenFull: "delete",
} as const;

const CHANGE: StoragePolicyChange = {
  kind: "conversations",
  keep: true,
  maxAgeDays: 90,
  afterArchiveDays: 7,
  maxBytes: 9_000,
  whenFull: "stop",
  confirmed: true,
  revision: 2,
};

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: ["insights", STORAGE_POLICIES_FEATURE],
  accounts: [
    { email: "ada@northwind.dev", password: PASSWORD, role: "admin" },
    { email: "alex@northwind.dev", password: PASSWORD, role: "member" },
  ],
  members: [
    {
      id: ALEX,
      name: "Alex Martin",
      email: "alex@northwind.dev",
      role: "member",
      deviceCount: 1,
    },
  ],
  insights: {
    leaving: { bytes: 1_200, count: 3, heldBytes: 700 },
    breakdown: BREAKDOWN,
    storage: {
      total: 4_200,
      disk: null,
      perMonth: null,
      curve: [],
      kinds: [
        {
          kind: "conversations",
          bytes: 4_200,
          count: 4,
          percent: null,
          runningOut: false,
          policy: { ...BEFORE, revision: 2 },
          heldBytes: 700,
        },
      ],
      fixedKinds: [{ kind: "costs", bytes: 300, count: 2 }],
      limit: {
        maxBytes: null,
        percent: null,
        runningOut: false,
        revision: 4,
        pending: null,
      },
    },
  },
};

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the storage half of the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let file: string;
    let api: ServerApiPort;
    let origin: string;

    async function signIn(email: string): Promise<SessionKey> {
      const signedIn = await api.signIn(origin, {
        email,
        password: PASSWORD,
        deviceName: "MacBook Pro",
        appVersion: "0.1.0",
      });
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
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("lets a stricter rule wait, tells everybody when it erases, and undoes it", async () => {
      const admin = await signIn("ada@northwind.dev");
      const member = await signIn("alex@northwind.dev");

      const set = await api.storage.setPolicy(admin, CHANGE);
      if (!set.ok) throw new Error("the rule was refused");
      const { effectiveAt } = set.value;

      expect(set.value).toEqual({
        revision: 3,
        effectiveAt: expect.any(String),
      });
      expect(await api.storage.read(admin, { period: "30d" })).toMatchObject({
        value: {
          kinds: [
            {
              policy: { afterArchiveDays: 7, whenFull: "stop", revision: 3 },
              heldBytes: 700,
              canStop: true,
              pending: {
                effectiveAt,
                bytes: 1_200,
                count: 3,
                replaces: BEFORE,
              },
            },
          ],
          fixedKinds: [{ kind: "costs", bytes: 300, count: 2 }],
        },
      });
      expect(await api.storage.status(member)).toMatchObject({
        value: {
          pending: [{ subject: "conversations", bytes: 1_200, effectiveAt }],
        },
      });
      expect(
        await api.storage.undoPolicy(admin, {
          kind: "conversations",
          revision: 2,
        }),
      ).toEqual({ ok: false, failure: "refused", reason: "policy-changed" });
      expect(
        await api.storage.undoPolicy(admin, {
          kind: "conversations",
          revision: 3,
        }),
      ).toEqual({
        ok: true,
        value: { revision: 4, effectiveAt: null },
      });
      expect(await api.storage.read(admin, { period: "30d" })).toMatchObject({
        value: { kinds: [{ policy: BEFORE, pending: null }] },
      });
    });

    it("tells every member the rules and what waits, without a size", async () => {
      const admin = await signIn("ada@northwind.dev");
      const member = await signIn("alex@northwind.dev");
      const set = await api.storage.setPolicy(admin, CHANGE);
      if (!set.ok) throw new Error("the rule was refused");

      expect(await api.storage.policies(member)).toEqual({
        ok: true,
        value: {
          kinds: [
            {
              kind: "conversations",
              keep: true,
              maxAgeDays: 90,
              afterArchiveDays: 7,
              maxBytes: 9_000,
              whenFull: "stop",
              pending: {
                effectiveAt: set.value.effectiveAt,
                replaces: BEFORE,
              },
            },
          ],
          limit: { maxBytes: null, pending: null },
          heldUntil: null,
          now: expect.any(String),
        },
      });
    });

    it("says what only the server holds of what a rule deletes", async () => {
      const admin = await signIn("ada@northwind.dev");
      const { confirmed: _confirmed, revision: _revision, ...limits } = CHANGE;

      expect(await api.storage.previewPolicy(admin, limits)).toEqual({
        ok: true,
        value: {
          bytes: 1_200,
          count: 3,
          revision: 2,
          heldBytes: 700,
          effectiveAt: expect.any(String),
        },
      });
    });

    it("tells everybody until when a restored server deletes nothing", async () => {
      const admin = await signIn("ada@northwind.dev");
      const member = await signIn("alex@northwind.dev");
      const heldUntil = "2027-01-06T09:00:00.000Z";
      await script({ insights: { ...SCRIPT.insights, heldUntil } });

      expect(await api.storage.read(admin, { period: "30d" })).toMatchObject({
        value: { heldUntil },
      });
      expect(await api.storage.policies(member)).toMatchObject({
        value: { heldUntil },
      });
    });

    it("refuses to undo when nothing waits", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(
        await api.storage.undoPolicy(admin, { kind: "documents", revision: 1 }),
      ).toEqual({
        ok: false,
        failure: "refused",
        reason: "nothing-pending",
      });
    });

    it("sets one limit for all, from the one that was read", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(
        await api.storage.setLimit(admin, { maxBytes: 5_000, revision: 3 }),
      ).toEqual({ ok: false, failure: "refused", reason: "policy-changed" });
      expect(
        await api.storage.setLimit(admin, { maxBytes: 4_100, revision: 4 }),
      ).toEqual({ ok: true, value: { revision: 5 } });
      expect(await api.storage.read(admin, { period: "30d" })).toMatchObject({
        value: {
          limit: {
            maxBytes: 4_100,
            percent: 102,
            runningOut: true,
            revision: 5,
          },
        },
      });
      expect(await api.storage.status(admin)).toMatchObject({
        value: {
          pending: [
            {
              subject: "total",
              bytes: expect.any(Number),
              effectiveAt: expect.any(String),
            },
          ],
        },
      });
    });

    it("says what a limit for all would delete, and from when", async () => {
      const admin = await signIn("ada@northwind.dev");
      const member = await signIn("alex@northwind.dev");

      expect(await api.storage.previewLimit(admin, 4_100)).toEqual({
        ok: true,
        value: { bytes: 100, effectiveAt: expect.any(String) },
      });
      expect(await api.storage.previewLimit(admin, null)).toEqual({
        ok: true,
        value: { bytes: 0, effectiveAt: null },
      });
      expect(await api.storage.previewLimit(member, null)).toEqual(FORBIDDEN);
    });

    it("tells an admin whose the stored bytes are", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(await api.storage.breakdown(admin)).toEqual({
        ok: true,
        value: BREAKDOWN,
      });
    });

    it("refuses a member what only an admin does", async () => {
      const member = await signIn("alex@northwind.dev");

      expect(
        await api.storage.undoPolicy(member, {
          kind: "documents",
          revision: 1,
        }),
      ).toEqual(FORBIDDEN);
      expect(
        await api.storage.setLimit(member, { maxBytes: null, revision: 4 }),
      ).toEqual(FORBIDDEN);
      expect(await api.storage.breakdown(member)).toEqual(FORBIDDEN);
    });
  },
);
