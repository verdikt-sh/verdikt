import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type {
  PullCostsInput,
  PulledCosts,
  SharedCostSession,
  SharedCostSlot,
} from "@repo/server-contract/costs.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import { startServer } from "./in-process-server";
import { serverClient, useServerEnvironment } from "./server-under-test";
import { SyncFixtures } from "./sync-fixtures";

const AT = "2026-12-10T09:00:00.000Z";

const PAGE = 500;

function slotOf(
  id: string,
  overrides: Partial<SharedCostSlot> = {},
): SharedCostSlot {
  return {
    id,
    slotAt: AT,
    taskId: "task-1",
    sessionId: "session-1",
    runId: "run-1",
    stepSeq: 2,
    attempt: 1,
    flow: "client-report",
    flowPersonal: false,
    step: "write",
    skill: "write-report",
    skillPersonal: false,
    agent: "claude",
    model: "claude-opus-5-6",
    inputTokens: 1,
    cacheReadTokens: 3_000_000_000,
    cacheWriteShortTokens: 3,
    cacheWriteLongTokens: 4,
    outputTokens: 5,
    webSearches: 6,
    replies: 7,
    usdNanos: 7_210_000_000,
    unpricedReplies: 1,
    ...overrides,
  };
}

function sessionOf(
  sessionId: string,
  overrides: Partial<SharedCostSession> = {},
): SharedCostSession {
  return {
    sessionId,
    taskId: "task-1",
    agent: "claude",
    title: "Write the report",
    gaps: [{ reason: "file-gone", missing: "all", from: AT, to: AT }],
    ...overrides,
  };
}

function send(
  { client }: Joined,
  ...slots: SharedCostSlot[]
): Promise<unknown> {
  return client.costs.append({ slots, sessions: [] });
}

function tell(
  { client }: Joined,
  ...sessions: SharedCostSession[]
): Promise<unknown> {
  return client.costs.append({ slots: [], sessions });
}

function pull(
  { client }: Joined,
  { after = 0, limit = PAGE, who = "everyone" }: Partial<PullCostsInput> = {},
): Promise<PulledCosts> {
  return client.costs.pull({ after, limit, who });
}

function idsOf({ slots }: PulledCosts): string[] {
  return slots.map(({ id }) => id);
}

class CostsOnADevice {
  public readonly slots = new Map<string, string>();
  public readonly read: string[] = [];
  #cursor = 0;

  public constructor(private readonly member: Joined) {}

  public async follow(limit = PAGE): Promise<void> {
    let more = true;
    while (more) {
      const page = await pull(this.member, { after: this.#cursor, limit });
      for (const { memberId, taskId } of page.forgotten) {
        for (const [key, task] of this.slots) {
          if (task === taskId && key.startsWith(`${memberId}/`)) {
            this.slots.delete(key);
          }
        }
      }
      for (const { memberId, id, taskId } of page.slots) {
        this.slots.set(`${memberId}/${id}`, taskId);
        this.read.push(id);
      }
      this.#cursor = page.cursor;
      ({ more } = page);
    }
  }
}

describe("the costs members send, kept by the server of their organization", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let fixtures: AccountsFixtures;
  let sync: SyncFixtures;
  let marie: Joined;
  let sam: Joined;
  let lea: Joined;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    const running = await startServer();
    ({ app } = running);
    const { baseUrl } = running;
    fixtures = new AccountsFixtures(container.getConnectionUri());
    sync = new SyncFixtures(fixtures, container.getConnectionUri());
    const { sessionToken } = await fixtures.signUpOwner(serverClient(baseUrl));
    const owner = serverClient(baseUrl, sessionToken);
    const { member } = await owner.account.me();
    marie = { client: owner, memberId: member.id, sessionToken };
    sam = await join({ baseUrl, owner, email: "sam@example.com" });
    lea = await join({ baseUrl, owner, email: "lea@example.com" });
  });

  beforeEach(async () => {
    for (const table of [
      "member_cost_slot",
      "member_cost_session",
      "member_cost_forgotten",
    ]) {
      await fixtures.query(`delete from ${table}`, []);
    }
    await role(lea, "admin");
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  async function role(
    { memberId }: Joined,
    name: "admin" | "member",
  ): Promise<void> {
    await fixtures.query("update auth_user set role = $2 where id = $1", [
      memberId,
      name,
    ]);
  }

  it("keeps every count of a slot, under the member of the session", async () => {
    await expect(
      sam.client.costs.append({
        slots: [slotOf("a")],
        sessions: [sessionOf("session-1")],
      }),
    ).resolves.toEqual({ slots: 1, sessions: 1 });

    await expect(pull(marie)).resolves.toMatchObject({
      who: "everyone",
      forgotten: [],
      slots: [{ ...slotOf("a"), memberId: sam.memberId }],
      sessions: [{ ...sessionOf("session-1"), memberId: sam.memberId }],
      more: false,
    });
  });

  it("keeps a slot and a session sent again once, as last sent, and hands them out again", async () => {
    await send(sam, slotOf("a"));
    await tell(sam, sessionOf("session-1"));
    const { cursor } = await pull(marie);

    await send(sam, slotOf("a", { usdNanos: 8 }), slotOf("a", { usdNanos: 9 }));
    await tell(sam, sessionOf("session-1", { gaps: [] }));

    const expected = {
      slots: [{ ...slotOf("a", { usdNanos: 9 }), memberId: sam.memberId }],
      sessions: [
        { ...sessionOf("session-1", { gaps: [] }), memberId: sam.memberId },
      ],
    };
    await expect(pull(marie, { after: cursor })).resolves.toMatchObject(
      expected,
    );
    await expect(pull(marie)).resolves.toMatchObject(expected);
  });

  it("keeps the same slot id from two members as two slots", async () => {
    await send(sam, slotOf("a"));
    await send(marie, slotOf("a", { usdNanos: 1 }));

    const { slots } = await pull(marie);
    expect(slots.map(({ memberId, usdNanos }) => [memberId, usdNanos])).toEqual(
      [
        [sam.memberId, 7_210_000_000],
        [marie.memberId, 1],
      ],
    );
  });

  it("never keeps the name of a personal flow, nor of its step", async () => {
    await send(sam, slotOf("a", { flowPersonal: true }));

    await expect(pull(marie)).resolves.toMatchObject({
      slots: [{ flow: null, step: null, flowPersonal: true }],
    });
  });

  it("never keeps the name of a personal skill, and tells it from no skill", async () => {
    await send(
      sam,
      slotOf("personal", { skill: "my-own-skill", skillPersonal: true }),
      slotOf("none", { skill: null }),
    );

    const { slots } = await pull(marie);
    expect(
      slots.map(({ skill, skillPersonal, flow, step }) => ({
        skill,
        skillPersonal,
        flow,
        step,
      })),
    ).toEqual([
      {
        skill: null,
        skillPersonal: true,
        flow: "client-report",
        step: "write",
      },
      {
        skill: null,
        skillPersonal: false,
        flow: "client-report",
        step: "write",
      },
    ]);
  });

  it("takes the NUL characters, which the database cannot hold, out of a title and the names", async () => {
    await sam.client.costs.append({
      slots: [
        slotOf("a", {
          flow: "client\u0000-report",
          step: "\u0000write",
          skill: "write-report\u0000",
          model: "claude-\u0000opus-5-6",
        }),
      ],
      sessions: [
        sessionOf("session-1"),
        sessionOf("session-2", { title: "a\u0000b" }),
      ],
    });

    await expect(pull(marie)).resolves.toMatchObject({
      slots: [slotOf("a")],
      sessions: [{ title: "Write the report" }, { title: "ab" }],
    });
  });

  it("refuses a name of nothing but NUL characters, and an id with one, as a bad request", async () => {
    const refused = { code: "BAD_REQUEST", status: 400 };

    await expect(
      tell(sam, sessionOf("session-1", { title: "\u0000" })),
    ).rejects.toMatchObject(refused);
    await expect(send(sam, slotOf("a\u0000"))).rejects.toMatchObject(refused);
    await expect(
      sam.client.costs.forget({ taskIds: ["task\u0000"] }),
    ).rejects.toMatchObject(refused);
  });

  it("gives a member their own costs whatever they ask, and says so", async () => {
    await send(sam, slotOf("sams"));
    await send(marie, slotOf("maries"));
    await tell(marie, sessionOf("maries", { title: "Salaries" }));
    await marie.client.costs.forget({ taskIds: ["secret"] });

    for (const who of ["me", "everyone"] as const) {
      const page = await pull(sam, { who });
      expect(page.who).toBe("me");
      expect(idsOf(page)).toEqual(["sams"]);
      expect(page.sessions).toEqual([]);
      expect(page.forgotten).toEqual([]);
    }
  });

  it("gives the owner and an admin the costs of everyone with the titles, or theirs alone", async () => {
    await send(sam, slotOf("sams"));
    await tell(sam, sessionOf("session-1"));
    await send(lea, slotOf("leas"));

    for (const member of [marie, lea]) {
      const page = await pull(member);
      expect(idsOf(page)).toEqual(["sams", "leas"]);
      expect(page.sessions).toMatchObject([{ title: "Write the report" }]);
    }
    const own = await pull(lea, { who: "me" });
    expect(own.who).toBe("me");
    expect(idsOf(own)).toEqual(["leas"]);
  });

  it("stops giving an admin who became a member the costs of the others, at the next pull", async () => {
    await send(lea, slotOf("leas"));
    const { cursor } = await pull(lea);

    await role(lea, "member");
    await send(sam, slotOf("sams"));

    await expect(pull(lea, { after: cursor })).resolves.toMatchObject({
      who: "me",
      slots: [],
    });
    expect(idsOf(await pull(lea))).toEqual(["leas"]);
  });

  it("forgets the costs a member asks for, and nothing of a colleague nor of another task", async () => {
    const elsewhere = { taskId: "task-2" };
    await send(sam, slotOf("a"), slotOf("b", elsewhere));
    await tell(sam, sessionOf("session-1"), sessionOf("session-2", elsewhere));
    await send(lea, slotOf("leas"));
    const { cursor } = await pull(marie);

    await expect(
      sam.client.costs.forget({ taskIds: ["task-1", "task-1"] }),
    ).resolves.toEqual({ tasks: 1 });

    const after = await pull(marie, { after: cursor });
    expect(after.forgotten).toEqual([
      { memberId: sam.memberId, taskId: "task-1" },
    ]);
    expect(after.slots).toEqual([]);
    const whole = await pull(marie);
    expect(idsOf(whole)).toEqual(["b", "leas"]);
    expect(whole.sessions).toMatchObject([{ sessionId: "session-2" }]);
  });

  it("forgets a task twice as once, told again to the devices", async () => {
    await sam.client.costs.forget({ taskIds: ["task-1"] });
    const { cursor } = await pull(marie);
    await sam.client.costs.forget({ taskIds: ["task-1"] });

    const told = [{ memberId: sam.memberId, taskId: "task-1" }];
    expect((await pull(marie)).forgotten).toEqual(told);
    expect((await pull(marie, { after: cursor })).forgotten).toEqual(told);
  });

  it.each([1, 2, PAGE])(
    "counts a task again when its costs are sent after it was forgotten, by pages of %i",
    async (limit) => {
      const upToDate = new CostsOnADevice(marie);
      await send(sam, slotOf("old"), slotOf("kept", { taskId: "task-2" }));
      await upToDate.follow(limit);

      await sam.client.costs.forget({ taskIds: ["task-1"] });
      await send(sam, slotOf("new"));

      const late = new CostsOnADevice(marie);
      for (const device of [upToDate, late]) {
        await device.follow(limit);
        expect([...device.slots.keys()].toSorted()).toEqual([
          `${sam.memberId}/kept`,
          `${sam.memberId}/new`,
        ]);
      }
    },
  );

  it("reads slots, sessions and forgotten tasks page by page, each one once", async () => {
    const { cursor: start } = await pull(marie);
    const sent = Array.from({ length: 1200 }, (_, index) => slotOf(`${index}`));
    for (let at = 0; at < sent.length; at += PAGE) {
      await send(sam, ...sent.slice(at, at + PAGE));
    }
    await tell(sam, sessionOf("session-1"));
    await sam.client.costs.forget({ taskIds: ["task-9"] });

    const pages: PulledCosts[] = [];
    let after = start;
    let more = true;
    while (more) {
      const page = await pull(marie, { after });
      pages.push(page);
      ({ cursor: after, more } = page);
    }

    expect(pages.map(({ slots }) => slots.length)).toEqual([500, 500, 200]);
    expect(pages.flatMap(idsOf)).toEqual(sent.map(({ id }) => id));
    expect(pages.flatMap(({ sessions }) => sessions)).toHaveLength(1);
    expect(pages.flatMap(({ forgotten }) => forgotten)).toHaveLength(1);
    await expect(pull(marie, { after })).resolves.toEqual({
      who: "everyone",
      forgotten: [],
      slots: [],
      sessions: [],
      cursor: after,
      more: false,
    });
  });

  it("misses nothing when two members write while a device follows", async () => {
    const device = new CostsOnADevice(marie);
    const rounds = Array.from({ length: 20 }, (_, index) => index);
    const writing = new AbortController();
    const following = (async () => {
      while (!writing.signal.aborted) {
        await device.follow(3);
      }
    })();
    try {
      await Promise.all(
        [sam, lea].map(async (member) => {
          for (const round of rounds) {
            await send(member, slotOf(`${member.memberId}-${round}`));
          }
        }),
      );
    } finally {
      writing.abort();
      await following;
    }
    await device.follow(3);

    expect(device.read.toSorted()).toEqual(
      [sam, lea]
        .flatMap(({ memberId }) => rounds.map((r) => `${memberId}-${r}`))
        .toSorted(),
    );
  });

  it("hands out at the next pull a slot that arrived in the middle of one", async () => {
    await send(sam, slotOf("before"));
    const lock = await sync.lockTable("member_cost_session");
    let page: PulledCosts;
    try {
      const pulling = pull(marie);
      await lock.waitForWaiters(1);
      await send(sam, slotOf("during"));
      await lock.release();
      page = await pulling;
    } finally {
      await lock.release();
    }

    expect(idsOf(page)).toEqual(["before"]);
    expect(idsOf(await pull(marie, { after: page.cursor }))).toEqual([
      "during",
    ]);
  });

  it("moves the number the devices follow when costs arrive and when they are forgotten, with no change to pull", async () => {
    const { reached } = await marie.client.sync.pull({ after: 0 });
    await send(sam, slotOf("a"));
    const sent = await marie.client.sync.pull({ after: reached });
    await sam.client.costs.forget({ taskIds: ["task-1"] });
    const forgotten = await marie.client.sync.pull({ after: sent.reached });

    expect(sent.changes).toEqual([]);
    expect(sent.reached).toBeGreaterThan(reached);
    expect(forgotten.reached).toBeGreaterThan(sent.reached);
  });

  it("takes an empty batch and moves nothing", async () => {
    const before = await sync.reached();

    await expect(
      sam.client.costs.append({ slots: [], sessions: [] }),
    ).resolves.toEqual({ slots: 0, sessions: 0 });

    await expect(sync.reached()).resolves.toBe(before);
  });
});
