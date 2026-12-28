import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type FakeServerScriptInput,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ServerApiPort,
  SessionKey,
  SyncMutation,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

type Role = "member" | "admin";

const MEMBERS = [
  {
    id: "marie",
    name: "Marie Dubois",
    email: "marie@northwind.dev",
    role: "owner",
    deviceCount: 2,
  },
  {
    id: "alex",
    name: "Alex Martin",
    email: "alex@northwind.dev",
    role: "admin",
    deviceCount: 2,
  },
  {
    id: "thomas",
    name: "Thomas Petit",
    email: "thomas@northwind.dev",
    role: "member",
    deviceCount: 2,
  },
] as const;

function scriptAs(role: Role): FakeServerScriptInput {
  return {
    answers: "ok",
    organisation: "Northwind",
    release: "0.1.0",
    protocol: 1,
    appFloor: { protocol: 1, release: "0.1.0" },
    accounts: [
      { email: "alex@northwind.dev", password: "correct-horse", role },
    ],
    members: [...MEMBERS],
  };
}

const SIGN_IN = {
  email: "alex@northwind.dev",
  password: "correct-horse",
  deviceName: "MacBook Pro",
  appVersion: "0.1.0",
};

const CLIENT_ID = "0190a3c2-7b1e-7c00-8000-0000000000c1";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000d1";

const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000d2";

const SAVED_AT = "2026-11-20T09:00:00.000Z";

const TASK: SyncMutation = {
  id: 1,
  name: "task.save",
  args: { id: TASK_ID, title: "Fix the login", updatedAt: SAVED_AT },
};

const THREAD: SyncMutation = {
  id: 2,
  name: "commentThread.save",
  args: { id: THREAD_ID, taskId: TASK_ID, updatedAt: SAVED_AT },
};

function resolve(id: number, threadId: string): SyncMutation {
  return {
    id,
    name: "commentThread.resolve",
    args: { id: threadId, resolvedAt: SAVED_AT, updatedAt: SAVED_AT },
  };
}

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the members half of the server API port's contract",
  ({ reach }) => {
    let directory: string;

    async function signedInAs(
      role: Role,
    ): Promise<{ api: ServerApiPort; session: SessionKey }> {
      const file = join(directory, "test-server.json");
      await writeFile(file, JSON.stringify(scriptAs(role)));
      const reached = await reach(file);
      const api = reached.api();
      const signedIn = await api.signIn(reached.origin, SIGN_IN);
      if (!signedIn.ok) throw new Error("the sign-in was refused");
      return {
        api,
        session: { origin: reached.origin, token: signedIn.value.token },
      };
    }

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("gives any member the directory of names, without an email or a role", async () => {
      const { api, session } = await signedInAs("member");

      await expect(api.listMemberDirectory(session)).resolves.toEqual({
        ok: true,
        value: MEMBERS.map(({ id, name }) => ({ id, name })),
      });
    });

    it("leaves a removed member out of the directory", async () => {
      const { api, session } = await signedInAs("admin");

      await api.removeMember(session, "thomas");

      await expect(api.listMemberDirectory(session)).resolves.toEqual({
        ok: true,
        value: [
          { id: "marie", name: "Marie Dubois" },
          { id: "alex", name: "Alex Martin" },
        ],
      });
    });

    it("gives a resolved thread back whole, with the member who resolved it, and refuses to resolve a thread it does not know", async () => {
      const { api, session } = await signedInAs("member");
      await api.pushMutations(session, {
        clientId: CLIENT_ID,
        mutations: [TASK, THREAD],
      });

      const pushed = await api.pushMutations(session, {
        clientId: CLIENT_ID,
        mutations: [
          resolve(3, THREAD_ID),
          resolve(4, "0190a3c2-7b1e-7c00-8000-00000000dead"),
        ],
      });

      expect(pushed).toMatchObject({
        ok: true,
        value: {
          results: [
            { id: 3, outcome: "applied", code: null },
            { id: 4, outcome: "refused", code: "SYNC.PARENT_NOT_FOUND" },
          ],
        },
      });
      const alex = memberIdOf("alex@northwind.dev");
      await expect(
        api.pullChanges(session, { after: 2, limit: 10 }),
      ).resolves.toEqual({
        ok: true,
        value: {
          changes: [
            {
              seq: 3,
              table: "comment_thread",
              row: {
                ...THREAD.args,
                owner: alex,
                resolvedAt: SAVED_AT,
                resolvedBy: alex,
              },
            },
          ],
          cursor: 3,
          reached: 3,
          more: false,
          directory: 0,
          storage: null,
          history: null,
        },
      });
    });

    it("lets a member rename themself, and moves the directory number of the next pull", async () => {
      const { api, session } = await signedInAs("member");

      await expect(api.renameAccount(session, "Alex M.")).resolves.toEqual({
        ok: true,
        value: null,
      });

      await expect(api.listMemberDirectory(session)).resolves.toMatchObject({
        ok: true,
        value: expect.arrayContaining([{ id: "alex", name: "Alex M." }]),
      });
      await expect(
        api.pullChanges(session, { after: 0, limit: 10 }),
      ).resolves.toMatchObject({ ok: true, value: { directory: 1 } });
    });

    it("refuses a rename without a session", async () => {
      const { api, session } = await signedInAs("member");

      await expect(
        api.renameAccount({ ...session, token: "forged" }, "Alex M."),
      ).resolves.toEqual({ ok: false, failure: "unauthorized" });
    });
  },
);
