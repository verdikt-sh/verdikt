import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type { CostPlace } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import type {
  CostDimension,
  CostReport,
  CostReportSpace,
} from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import { GetCostReportQuery } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.query";
import { GetTaskCostQuery } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.query";
import type { GetTaskCostResponseDto } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.response.dto";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import { CostRecordService } from "@repo/core/modules/cost/services/cost-record/cost-record.service";
import { COSTS_SENT_EVERY_MS } from "@repo/core/modules/cost/services/cost-sync/cost-sync.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { ResendStartedEvent } from "@repo/core/modules/sync/domain/sync-organisation/resend-started.event";
import {
  openCostGap,
  replyTokens,
  saveCosts,
  startCostSession,
  titleCostSession,
} from "@repo/core/test-utils/cost-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  type ConnectedMac,
  MacsOnOneServer,
  NORTHWIND_ID,
  SAM,
} from "@repo/core/test-utils/macs-on-one-server";
import {
  heldSending,
  backWithRulesUnread,
  ruleSending,
} from "@repo/core/test-utils/sending-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NORTHWIND: CostReportSpace = {
  kind: "organisation",
  orgId: NORTHWIND_ID,
};
const MINE: CostReportSpace = { kind: "mine" };
const SOON = 5000;
const EVER = { from: null, to: "2027-01-01T00:00:00.000Z" };

interface Work {
  id: string;
  usd: number | null;
  index?: number;
  place?: Partial<CostPlace>;
}

function ownerOf({ identity }: ConnectedMac) {
  return { orgId: identity.orgId, memberId: identity.owner };
}

function work(
  mac: ConnectedMac,
  { id, usd, index = 1, place = {} }: Work,
): Promise<void> {
  return saveCosts(mac.bed.module, [
    {
      id,
      usd,
      place: {
        owner: ownerOf(mac),
        taskId: documentTaskId(index),
        sessionId: `session of ${id}`,
        ...place,
      },
    },
  ]);
}

function reportOn(
  { bed }: ConnectedMac,
  {
    space = NORTHWIND,
    by = "task",
  }: { space?: CostReportSpace; by?: CostDimension } = {},
): Promise<CostReport> {
  return bed.queries.execute(
    new GetCostReportQuery({
      space,
      timeZone: "Europe/Paris",
      range: EVER,
      previous: null,
      by,
      thenBy: null,
      filters: [],
    }),
  );
}

function costOn(
  { bed }: ConnectedMac,
  index: number,
): Promise<GetTaskCostResponseDto> {
  return bed.queries.execute(
    new GetTaskCostQuery({ taskId: documentTaskId(index) }),
  );
}

async function amounts(
  mac: ConnectedMac,
  by: CostDimension,
): Promise<Record<string, number | null>> {
  const { rows } = await reportOn(mac, { by });
  return Object.fromEntries(rows.map(({ name, amount }) => [name, amount.usd]));
}

async function shows(
  mac: ConnectedMac,
  { usd, space = NORTHWIND }: { usd: number; space?: CostReportSpace },
): Promise<void> {
  await vi.waitFor(async () => {
    expect((await reportOn(mac, { space })).total.usd).toBe(usd);
  }, SOON);
}

function queueOf({ bed }: ConnectedMac): CostQueueService {
  return bed.module.get(CostQueueService, { strict: false });
}

function readsReply({ bed }: ConnectedMac, sessionId: string): Promise<void> {
  const at = bed.clock.now();
  const conversation = { conversationId: "c", conversationFile: "/c.jsonl" };
  const session = {
    ...conversation,
    sessionId,
    taskId: documentTaskId(2),
    agent: "claude",
    stepIndex: null,
    startedAt: at,
    lastActiveAt: at,
  };
  return bed.module.get(CostRecordService, { strict: false }).record([
    {
      conversation: {
        ...conversation,
        agent: "claude",
        sessions: [session],
        holders: [session],
        holds: [{ sessionId, from: new Date(0), to: null }],
      },
      reading: {
        replies: [replyTokens({ id: "claude:late", at })],
        cursor: "1",
        more: false,
        missing: null,
        unread: null,
        lastToldAt: null,
      },
    },
  ]);
}

async function sessionsHeldBy(mac: ConnectedMac): Promise<(string | null)[]> {
  const rows = await mac.bed.module
    .get<symbol, CostDb>(COST_DB, { strict: false })
    .selectFrom("cost_session")
    .select("title")
    .execute();
  return rows.map(({ title }) => title);
}

describe("costs between the devices and members of an organisation", () => {
  let macs: MacsOnOneServer;
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-cost-sync-"));
    macs = new MacsOnOneServer(join(directory, "test-server.json"), [
      CoreCostModule,
    ]);
    await macs.answers("ok");
  });

  afterEach(async () => {
    await macs.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function synced(...some: ConnectedMac[]): Promise<void> {
    for (const mac of some) {
      mac.bed.clock.advance(COSTS_SENT_EVERY_MS);
      await macs.synced(mac);
    }
  }

  it("shows everyone to an owner, by member, and a member their own part", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await work(marie, { id: "a", usd: 1 });
    await work(sam, { id: "b", usd: 2, index: 2 });
    await synced(sam, marie);

    await shows(marie, { usd: 3 });
    await expect(reportOn(marie)).resolves.toMatchObject({
      scope: "everyone",
      serverTooOld: false,
      othersAsOf: null,
    });
    expect(Object.values(await amounts(marie, "member"))).toEqual([2, 1]);
    expect(await amounts(marie, "member")).toMatchObject({ You: 1 });
    await shows(sam, { usd: 2 });
    await expect(reportOn(sam)).resolves.toMatchObject({ scope: "me" });
    await shows(marie, { usd: 1, space: MINE });
  });

  it("tells an owner what a task of a member cost, and a member nothing of the owner's", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await work(marie, { id: "a", usd: 1 });
    await work(sam, { id: "b", usd: 2, index: 2 });
    await synced(sam, marie, sam);
    await shows(marie, { usd: 3 });

    await expect(costOn(marie, 2)).resolves.toMatchObject({
      total: { usd: 2 },
      sessions: [{ sessionId: "session of b", amount: { usd: 2 } }],
    });
    await expect(costOn(sam, 1)).resolves.toBeNull();
  });

  it("shows a person the same total on both of their devices, and names the task of the other one", async () => {
    const here = await macs.open();
    const there = await macs.open({ index: 2 });
    await work(here, { id: "a", usd: 1 });
    await work(there, { id: "b", usd: 2, index: 2 });
    await synced(here, there, here);

    await shows(here, { usd: 3 });
    await shows(there, { usd: 3 });
    await shows(here, { usd: 3, space: MINE });
    expect((await reportOn(here)).rows.map(({ name }) => name)).toEqual([
      "Report for acme",
      "Report for acme",
    ]);
  });

  it("calls a task it never learned unknown, never deleted, and does not open it", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await work(sam, { id: "b", usd: 2, index: 7 });
    await synced(sam, marie);

    await shows(marie, { usd: 2 });
    expect(await amounts(marie, "task")).toEqual({ "Unknown task": 2 });
    expect((await reportOn(marie)).rows[0]?.target).toMatchObject({
      opens: null,
    });
  });

  it("keeps the costs while the server is away and says since when it heard nothing", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await macs.answers("unreachable");
    await work(sam, { id: "b", usd: 2, index: 2 });
    await synced(sam, marie);
    await macs.checked(marie);
    await vi.waitFor(async () => {
      expect((await reportOn(marie)).othersAsOf).not.toBeNull();
    }, SOON);
    expect((await reportOn(marie)).total.usd).toBe(0);

    await macs.answers("ok");
    await macs.checked(marie);
    await synced(sam, marie);
    await shows(marie, { usd: 2 });
  });

  it("deletes the costs of the others once an owner is only a member", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await work(marie, { id: "a", usd: 1 });
    await work(sam, { id: "b", usd: 2, index: 2 });
    await synced(sam, marie);
    await shows(marie, { usd: 3 });

    await macs.answers("ok", { role: "member" });
    await work(sam, { id: "c", usd: 4, index: 2 });
    await synced(sam, marie);

    await shows(marie, { usd: 1 });
    expect((await reportOn(marie)).scope).toBe("me");
  });

  it("takes the costs of a task back out of the organisation, even asked while the server is away", async () => {
    const sam = await macs.open({ email: SAM, index: 2 });
    const marie = await macs.open();
    await work(sam, { id: "b", usd: 2, index: 2 });
    await synced(sam, marie);
    await shows(marie, { usd: 2 });

    await macs.answers("unreachable");
    await macs.toPersonal(sam, 2);
    await shows(sam, { usd: 2, space: MINE });
    expect((await reportOn(sam)).total.usd).toBe(0);
    await macs.answers("ok");
    await synced(sam, marie);
    await shows(marie, { usd: 0 });

    await macs.toOrganisation(sam, 2);
    await synced(sam, marie);
    await shows(marie, { usd: 2 });
  });

  it.each([
    {
      held: "turned off",
      sending: { rules: { costs: "never" }, revision: 1 },
      waiting: null,
    },
    {
      held: "full",
      sending: { full: ["costs"], revision: 1 },
      waiting: { count: 1, bytes: null },
    },
  ] as const)(
    "sends no cost while they are $held, though it still takes a task back, then sends each once",
    async ({ sending, waiting }) => {
      const features = ["labels", "costs", "send-rules"];
      await macs.answers("ok", { features });
      const sam = await macs.open({ email: SAM, index: 2 });
      const marie = await macs.open();
      await work(sam, { id: "a", usd: 1, index: 2 });
      await synced(sam, marie);
      await shows(marie, { usd: 1 });

      await macs.answers("ok", {
        features,
        sending: {
          ...sending,
          full: [...("full" in sending ? sending.full : [])],
        },
      });
      await macs.checked(sam);
      await vi.waitFor(async () => {
        const storage = sam.bed.module.get(DeviceStorageService, {
          strict: false,
        });
        expect(await storage.takes(NORTHWIND_ID, "costs")).toBe(false);
      }, SOON);
      await work(sam, { id: "b", usd: 2, index: 3 });
      await synced(sam, marie);
      expect((await reportOn(marie)).total.usd).toBe(1);
      await expect(
        heldSending(sam.bed.module, { orgId: NORTHWIND_ID, kind: "costs" }),
      ).resolves.toEqual(waiting);

      await macs.toPersonal(sam, 2);
      await synced(sam, marie);
      await shows(marie, { usd: 0 });

      await macs.answers("ok", { features, sending: { revision: 2 } });
      await macs.checked(sam);
      await synced(sam, marie);
      await shows(marie, { usd: 2 });
    },
  );

  it("sends a personal flow or skill without its name, and still says it is one", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await work(sam, {
      id: "b",
      usd: 2,
      index: 2,
      place: {
        step: {
          runId: "run",
          seq: 0,
          attempt: 0,
          flow: "secret-flow",
          flowPersonal: true,
          name: "secret-step",
        },
        skill: { name: "secret-skill", personal: true },
      },
    });
    await synced(sam, marie);

    await shows(marie, { usd: 2 });
    expect(await amounts(marie, "flow")).toEqual({ "Personal flow": 2 });
    expect(await amounts(marie, "skill")).toEqual({ "Personal skill": 2 });
    expect(await amounts(sam, "flow")).toEqual({ "/secret-flow": 2 });
  });

  it("says what could not be counted on the device of another member", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await work(sam, { id: "b", usd: null, index: 2 });
    await openCostGap(sam.bed.module, {
      owner: ownerOf(sam),
      taskId: documentTaskId(2),
      sessionId: "missed",
      reason: "file-gone",
    });
    await synced(sam, marie);

    await vi.waitFor(async () => {
      expect((await reportOn(marie)).uncounted.sessions).toBe(2);
    }, SOON);
    expect((await reportOn(marie)).total.usd).toBeNull();
  });

  it("waits for a server that does not take costs yet, and says so", async () => {
    await macs.answers("ok", { features: ["labels"] });
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await work(sam, { id: "b", usd: 2, index: 2 });
    await synced(sam, marie);
    await expect(reportOn(marie)).resolves.toMatchObject({
      scope: "me",
      serverTooOld: true,
      total: { usd: 0 },
    });

    await macs.answers("ok");
    await macs.checked(sam);
    await macs.checked(marie);
    await synced(sam, marie);
    await shows(marie, { usd: 2 });
    await expect(reportOn(marie)).resolves.toMatchObject({
      scope: "everyone",
      serverTooOld: false,
    });
  });

  it("sends more than a page holds, and names longer than the server takes", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await saveCosts(
      sam.bed.module,
      Array.from({ length: 1200 }, (_, at) => ({
        id: String(at),
        usd: 1,
        place: {
          owner: ownerOf(sam),
          taskId: documentTaskId(2),
          sessionId: `session ${String(at)}`,
          skill: { name: "long".repeat(100), personal: false },
        },
      })),
    );
    await synced(sam, marie);

    await shows(marie, { usd: 1200 });
    expect(await amounts(marie, "skill")).toEqual({
      ["long".repeat(64)]: 1200,
    });
  });

  it("sends the costs again to a server restored from a backup", async () => {
    const mac = await macs.open();
    await work(mac, { id: "a", usd: 2 });
    await macs.synced(mac);
    await shows(mac, { usd: 2 });
    macs.loseCosts();

    mac.bed.module
      .get(EventBus, { strict: false })
      .publish(new ResendStartedEvent(NORTHWIND_ID, mac.bed.clock.now()));

    const other = await macs.open({ index: 2 });
    await vi.waitFor(async () => {
      await macs.synced(other);
      expect((await reportOn(other)).total.usd).toBe(2);
    }, SOON);
    await shows(mac, { usd: 2 });
  });

  it("keeps nothing of the others once the organisation is left", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    await work(marie, { id: "a", usd: 1 });
    await work(sam, { id: "b", usd: 2, index: 2 });
    await synced(sam, marie);
    await shows(marie, { usd: 3 });

    await macs.leave(marie);

    await shows(marie, { usd: 1, space: MINE });
    expect((await reportOn(marie, { space: MINE })).rows).toHaveLength(1);
  });

  it("takes the costs of a returned task back even when a reading was under way", async () => {
    const sam = await macs.open({ email: SAM, index: 2 });
    const marie = await macs.open();
    await work(sam, { id: "b", usd: 2, index: 2 });
    await synced(sam, marie);
    await shows(marie, { usd: 2 });

    const returned = Promise.withResolvers<void>();
    const reading = queueOf(sam).run([documentTaskId(2)], async () => {
      await returned.promise;
      await readsReply(sam, "session of b");
    });
    await macs.toPersonal(sam, 2);
    returned.resolve();
    await reading;
    await queueOf(sam).settled();
    await synced(sam, marie);

    await shows(marie, { usd: 0 });
    expect((await reportOn(marie)).rows).toEqual([]);
  });

  describe("while the server still answers a send", () => {
    let sam: ConnectedMac;
    let marie: ConnectedMac;
    let answered: PromiseWithResolvers<void>;

    beforeEach(async () => {
      sam = await macs.open({ email: SAM, index: 2 });
      marie = await macs.open();
      await startCostSession(sam.bed.module, {
        id: "session of b",
        taskId: documentTaskId(2),
        conversationId: "c",
        conversationFile: null,
        startedAt: sam.bed.clock.now(),
      });
      await work(sam, { id: "b", usd: 2, index: 2 });
      answered = Promise.withResolvers<void>();
      const kept = macs.holdsNextAppend(answered.promise);
      const sending = synced(sam);
      await kept;
      await macs.toPersonal(sam, 2);
      await queueOf(sam).settled();
      await sending;
    });

    it("sends nothing more of the sessions of a task returned meanwhile", async () => {
      answered.resolve();
      await synced(sam, marie);
      await vi.waitFor(async () => {
        expect(await sessionsHeldBy(marie)).toEqual([]);
      }, SOON);

      await titleCostSession(sam.bed.module, {
        id: "session of b",
        title: "Mine alone",
      });
      await work(sam, { id: "other", usd: 4, index: 3 });
      await synced(sam, marie);

      await shows(marie, { usd: 4 });
      expect(await sessionsHeldBy(marie)).toEqual([null]);
    });

    it("sends again the costs of a task returned and moved again meanwhile", async () => {
      await macs.toOrganisation(sam, 2);
      await queueOf(sam).settled();
      answered.resolve();
      await titleCostSession(sam.bed.module, {
        id: "session of b",
        title: "Shared again",
      });
      await synced(sam, marie);

      await shows(marie, { usd: 2 });
      expect(await sessionsHeldBy(marie)).toEqual(["Shared again"]);
    });
  });

  it("gives back to Personal what a device without the task counted, once another returned it", async () => {
    const here = await macs.open();
    const there = await macs.open({ index: 3 });
    await work(here, { id: "a", usd: 1 });
    await work(there, { id: "b", usd: 2 });
    await synced(here, there, here);
    await shows(here, { usd: 3 });
    await shows(there, { usd: 3 });

    await macs.toPersonal(here, 1);
    await synced(here, there);

    await shows(here, { usd: 0 });
    await shows(there, { usd: 0 });
    await shows(there, { usd: 2, space: MINE });
    expect((await reportOn(there)).rows).toEqual([]);
  });

  it("names a session to the organisation only while its conversations are sent there", async () => {
    const marie = await macs.open();
    const sam = await macs.open({ email: SAM, index: 2 });
    const named = async (
      conversations: "never" | "required",
      title: string | null,
    ) => {
      await ruleSending(sam.bed.module, {
        orgId: NORTHWIND_ID,
        rules: { conversations },
      });
      await synced(sam, marie);
      await vi.waitFor(async () => {
        await macs.checked(marie);
        expect(await sessionsHeldBy(marie)).toEqual([title]);
      }, SOON);
    };
    await startCostSession(sam.bed.module, {
      id: "session of b",
      taskId: documentTaskId(2),
      conversationId: "c",
      conversationFile: null,
      startedAt: sam.bed.clock.now(),
    });
    await titleCostSession(sam.bed.module, {
      id: "session of b",
      title: "Let the intern go",
    });
    await work(sam, { id: "b", usd: 2, index: 2 });

    await named("never", null);
    await shows(marie, { usd: 2 });
    await named("required", "Let the intern go");
    await named("never", null);
  });

  it.each([
    { rule: "never", leaves: false },
    { rule: "required", leaves: true },
  ] as const)(
    "holds what was done out of reach until the rules are read again, then follows them ($rule)",
    async ({ rule, leaves }) => {
      const sam = await macs.open({ email: SAM, index: 2 });
      const marie = await macs.open();
      const read = await backWithRulesUnread({
        module: sam.bed.module,
        orgId: NORTHWIND_ID,
        kind: "costs",
        features: ["labels", "costs"],
        was: "required",
        rule,
        script: ({ answers, ...changes }) =>
          macs.answers(answers === "unreachable" ? answers : "ok", {
            ...changes,
            features: [...(changes.features ?? [])],
          }),
        meanwhile: () => work(sam, { id: "a", usd: 1, index: 2 }),
      });
      await macs.checked(marie);
      await synced(sam, marie);
      expect((await reportOn(marie)).total.usd).toBe(0);

      await read();
      await synced(sam, marie);
      await shows(marie, { usd: leaves ? 1 : 0 });
    },
  );
});
