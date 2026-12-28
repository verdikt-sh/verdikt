import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ServerApiPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  PulledCosts,
  SharedCostSlot,
} from "@repo/core/modules/server/domain/server/server-costs.types";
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
  features: ["costs"],
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
    { email: "sam@northwind.dev", password: "correct-horse", role: "owner" },
  ],
};

const SIGN_IN = {
  email: "alex@northwind.dev",
  password: "correct-horse",
  deviceName: "MacBook Pro",
  appVersion: "0.1.0",
};

function slot(overrides: Partial<SharedCostSlot> = {}): SharedCostSlot {
  return {
    id: "a".repeat(32),
    slotAt: "2026-12-10T09:15:00.000Z",
    taskId: "0190a3c2-7b1e-7c00-8000-0000000000d1",
    sessionId: "0190a3c2-7b1e-7c00-8000-0000000000e1",
    runId: null,
    stepSeq: null,
    attempt: null,
    flow: "client-report",
    flowPersonal: false,
    step: "write",
    skill: null,
    skillPersonal: false,
    agent: "claude",
    model: "claude-opus-5-6",
    inputTokens: 1000,
    cacheReadTokens: 0,
    cacheWriteShortTokens: 0,
    cacheWriteLongTokens: 0,
    outputTokens: 200,
    webSearches: 0,
    replies: 1,
    usdNanos: 8_000_000,
    unpricedReplies: 0,
    ...overrides,
  };
}

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the costs half of the server API port's contract",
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
      session = await signedInAs(SIGN_IN.email);
    });

    async function signedInAs(email: string): Promise<SessionKey> {
      const signedIn = await api.signIn(origin, { ...SIGN_IN, email });
      if (!signedIn.ok) throw new Error("the sign-in was refused");
      return { origin, token: signedIn.value.token };
    }

    async function pulled(key: SessionKey): Promise<PulledCosts> {
      const window = { after: 0, limit: 10, who: "everyone" as const };
      const answer = await api.costs.pull(key, window);
      if (!answer.ok) throw new Error("the pull was refused");
      return answer.value;
    }

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("replaces a slot sent again, and gives it back once", async () => {
      await api.costs.append(session, {
        slots: [slot(), slot({ id: "b".repeat(32) })],
        sessions: [],
      });
      await expect(
        api.costs.append(session, {
          slots: [slot({ usdNanos: 9_000_000 })],
          sessions: [],
        }),
      ).resolves.toEqual({ ok: true, value: { slots: 1, sessions: 0 } });

      const first = await api.costs.pull(session, {
        after: 0,
        limit: 1,
        who: "me",
      });
      expect(first).toMatchObject({
        ok: true,
        value: { slots: [{ id: "b".repeat(32) }], more: true },
      });
      const after = first.ok ? first.value.cursor : 0;
      await expect(
        api.costs.pull(session, { after, limit: 10, who: "me" }),
      ).resolves.toMatchObject({
        ok: true,
        value: {
          slots: [{ ...slot(), usdNanos: 9_000_000 }],
          more: false,
        },
      });
    });

    it("keeps the last word on a session, and gives it back with its member", async () => {
      const told = {
        sessionId: "session-1",
        taskId: "task-1",
        agent: "claude",
        title: "Write the reply",
        gaps: [
          {
            reason: "file-gone",
            missing: "all" as const,
            from: "2026-12-10T09:00:00.000Z",
            to: "2026-12-10T09:30:00.000Z",
          },
        ],
      };
      await api.costs.append(session, { slots: [], sessions: [told] });
      await api.costs.append(session, {
        slots: [slot()],
        sessions: [{ ...told, gaps: [] }],
      });

      await expect(
        api.costs.pull(session, { after: 0, limit: 10, who: "me" }),
      ).resolves.toMatchObject({
        ok: true,
        value: { slots: [slot()], sessions: [{ ...told, gaps: [] }] },
      });
    });

    it("gives everyone's costs to an owner, and a member theirs whatever they ask", async () => {
      const owner = await signedInAs("sam@northwind.dev");
      await api.costs.append(owner, { slots: [slot()], sessions: [] });
      await api.costs.append(session, { slots: [slot()], sessions: [] });

      const everyone = await pulled(owner);
      expect(everyone.who).toBe("everyone");
      expect(new Set(everyone.slots.map(({ memberId }) => memberId)).size).toBe(
        2,
      );
      const mine = await pulled(session);
      expect(mine.who).toBe("me");
      expect(mine.slots).toHaveLength(1);
    });

    it("forgets a task and says so, and counts it again once it is sent again", async () => {
      await api.costs.append(session, { slots: [slot()], sessions: [] });
      const { taskId } = slot();
      await expect(
        api.costs.forget(session, { taskIds: [taskId] }),
      ).resolves.toEqual({ ok: true, value: { tasks: 1 } });
      const after = await pulled(session);
      expect(after.slots).toEqual([]);
      expect(after.forgotten).toMatchObject([{ taskId }]);

      await api.costs.append(session, { slots: [slot()], sessions: [] });
      const again = await pulled(session);
      expect(again.forgotten).toMatchObject([{ taskId }]);
      expect(again.slots).toMatchObject([slot()]);
    });

    it("keeps no name of a personal flow or skill, and says that it is personal", async () => {
      await api.costs.append(session, {
        slots: [
          slot({ flowPersonal: true, skill: "mine", skillPersonal: true }),
        ],
        sessions: [],
      });
      await expect(pulled(session)).resolves.toMatchObject({
        slots: [
          {
            flow: null,
            flowPersonal: true,
            step: null,
            skill: null,
            skillPersonal: true,
          },
        ],
      });
    });
  },
);
