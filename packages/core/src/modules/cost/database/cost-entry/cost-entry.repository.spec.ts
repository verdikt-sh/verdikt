import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import type { ReplyTokens } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { costRepositories } from "@repo/core/modules/cost/cost.module";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
  type CostSettling,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import type { CostGap } from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import type { CostPlace } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { costPlace, replyTokens } from "@repo/core/test-utils/cost-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({ providers: costRepositories() })
class CostEntryFixtureModule {}

interface EntryInput extends Partial<ReplyTokens> {
  nanos?: number | null;
  place?: Partial<CostPlace>;
}

const NINE = new Date("2026-12-24T09:00:00.000Z");
const QUARTER_PAST = new Date("2026-12-24T09:15:00.000Z");
const SINCE = new Date("2026-11-24T00:00:00.000Z");
const PERSONAL = { orgId: "personal", memberId: "me" };
const ACME = { orgId: "acme", memberId: "me-at-acme" };
const OTHER = { orgId: "other", memberId: "me-at-other" };

function entry({
  nanos = 100,
  place = {},
  ...reply
}: EntryInput = {}): CostEntryAggregate {
  const recorded = CostEntryAggregate.record({
    place: costPlace(place),
    reply: replyTokens({ at: NINE, ...reply }),
  });
  recorded.priced(nanos);
  return recorded;
}

function gap(given: Partial<CostGap> = {}): CostGap {
  return {
    sessionId: "session",
    conversationId: "conversation",
    conversationFile: "/a.jsonl",
    owner: ACME,
    taskId: "task",
    agent: "claude",
    agentVersion: null,
    reason: "file-gone",
    missing: "all",
    from: NINE,
    to: QUARTER_PAST,
    ...given,
  };
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "CostEntryRepository, on SQLite only: the costs are counted on the device",
  () => {
    let module: TestingModule;
    let costs: CostEntryRepositoryPort;
    let db: CostDb;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [CostEntryFixtureModule],
      }));
      costs = module.get<symbol, CostEntryRepositoryPort>(
        COST_ENTRY_REPOSITORY,
      );
      db = module.get<symbol, CostDb>(COST_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    function slots() {
      return db
        .selectFrom("cost_slot")
        .innerJoin("cost_place", "cost_place.id", "cost_slot.place_id")
        .select([
          "session_id",
          "slot_at",
          "output_tokens",
          "replies",
          "usd_nanos",
          "unpriced_replies",
        ])
        .orderBy("session_id")
        .orderBy("slot_at")
        .execute();
    }

    function spaces() {
      return db
        .selectFrom("cost_space")
        .selectAll()
        .orderBy("org_id")
        .execute();
    }

    it("gives back a saved entry with its place, its counts and its price", async () => {
      const full = entry({
        id: "claude:msg_full",
        region: "us",
        subagent: "general-purpose",
        webSearches: 2,
        place: {
          step: {
            runId: "run",
            seq: 2,
            attempt: 3,
            flow: "release",
            flowPersonal: true,
            name: "review",
          },
          skill: { name: "review", personal: true },
        },
      });
      const bare = entry({ id: "claude:msg_bare", nanos: null });
      await costs.save([full, bare]);

      await expect(costs.getById(full.id)).resolves.toEqual(full);
      await expect(costs.getById(bare.id)).resolves.toEqual(bare);
      await expect(costs.getById("claude:unknown")).resolves.toBeNull();
      expect(await costs.findAll()).toHaveLength(2);
    });

    it("sums the entries of one place and one quarter of an hour, and says how many have no price", async () => {
      await costs.save([
        entry({ id: "a", nanos: 100 }),
        entry({ id: "b", nanos: null }),
        entry({ id: "c", nanos: 5, at: QUARTER_PAST }),
        entry({ id: "d", nanos: 7, place: { sessionId: "two" } }),
      ]);

      const slot = { output_tokens: 100, replies: 1, unpriced_replies: 0 };
      expect(await slots()).toEqual([
        {
          session_id: "session",
          slot_at: NINE,
          output_tokens: 200,
          replies: 2,
          usd_nanos: 100,
          unpriced_replies: 1,
        },
        { ...slot, session_id: "session", slot_at: QUARTER_PAST, usd_nanos: 5 },
        { ...slot, session_id: "two", slot_at: NINE, usd_nanos: 7 },
      ]);
    });

    it("counts an entry saved again once, at its new counts", async () => {
      const recorded = entry({ id: "a", nanos: 100 });
      await costs.save([recorded, entry({ id: "b", nanos: 1 })]);
      recorded.raise(
        "session",
        replyTokens({ tokens: { ...recorded.counted.tokens, output: 900 } }),
      );
      recorded.priced(700);
      await costs.save(recorded);

      expect(await slots()).toMatchObject([
        { output_tokens: 1000, replies: 2, usd_nanos: 701 },
      ]);
      await expect(costs.getById("a")).resolves.toEqual(recorded);
    });

    it("saves more entries than one statement takes", async () => {
      const many = Array.from({ length: 1201 }, (_, at) =>
        entry({
          id: `reply-${String(at)}`,
          nanos: 1,
          place: { sessionId: `session-${String(at % 3)}` },
        }),
      );
      await costs.save(many);

      const found = await costs.findByIds(many.map(({ id }) => id));
      expect(found).toHaveLength(1201);
      const counted = await slots();
      expect(counted).toHaveLength(3);
      expect(counted.reduce((sum, { usd_nanos }) => sum + usd_nanos, 0)).toBe(
        1201,
      );
    });

    it("takes a deleted entry out of its slot, and drops a slot left empty", async () => {
      const first = entry({ id: "a", nanos: 100 });
      const second = entry({ id: "b", nanos: 1 });
      await costs.save([first, second]);

      await expect(costs.delete(first)).resolves.toBe(true);
      await expect(costs.delete(first)).resolves.toBe(false);
      expect(await slots()).toMatchObject([{ replies: 1, usd_nanos: 1 }]);
      await costs.delete(second);
      expect(await slots()).toEqual([]);
    });

    it("keeps how far a conversation is read with its entries, and the first date a space is counted since", async () => {
      const read = { conversationFile: "/a.jsonl", cursor: "one", at: NINE };
      const space = { orgId: "personal", countedSince: SINCE };
      await costs.record({
        entries: [entry()],
        spaces: [space],
        reads: [read],
      });
      await costs.record({
        entries: [],
        spaces: [{ ...space, countedSince: NINE }],
        reads: [{ ...read, cursor: "two", at: QUARTER_PAST }],
      });

      expect(await db.selectFrom("cost_cursor").selectAll().execute()).toEqual([
        {
          conversation_file: "/a.jsonl",
          cursor_json: "two",
          read_at: QUARTER_PAST,
          settled: false,
        },
      ]);
      expect(await spaces()).toEqual([
        { org_id: "personal", counted_since: SINCE },
      ]);
    });

    it("moves the costs of a task with it, and leaves those of the others", async () => {
      await costs.record({
        entries: [
          entry({ id: "a", place: { owner: PERSONAL, taskId: "moved" } }),
          entry({ id: "b", place: { owner: PERSONAL, taskId: "stays" } }),
        ],
        spaces: [{ orgId: PERSONAL.orgId, countedSince: SINCE }],
        reads: [],
      });

      await costs.moveTask("moved", ACME);

      expect((await costs.getById("a"))?.place.owner).toEqual(ACME);
      expect((await costs.getById("b"))?.place.owner).toEqual(PERSONAL);
      expect(await slots()).toHaveLength(2);
      expect(await spaces()).toEqual([
        { org_id: "acme", counted_since: SINCE },
        { org_id: "personal", counted_since: SINCE },
      ]);
    });

    it("brings the costs of an organisation left back to Personal, and forgets the organisation", async () => {
      await costs.record({
        entries: [
          entry({ id: "a", place: { owner: ACME, taskId: "one" } }),
          entry({ id: "b", place: { owner: OTHER, taskId: "two" } }),
        ],
        spaces: [ACME, OTHER].map(({ orgId }) => ({
          orgId,
          countedSince: SINCE,
        })),
        reads: [],
      });

      await costs.leaveOrganisation("acme", PERSONAL);

      expect((await costs.getById("a"))?.place.owner).toEqual(PERSONAL);
      expect((await costs.getById("b"))?.place.owner).toEqual(OTHER);
      expect((await spaces()).map(({ org_id }) => org_id)).toEqual([
        "other",
        "personal",
      ]);
    });

    function gaps() {
      return db
        .selectFrom("cost_gap")
        .select(["session_id", "conversation_id", "org_id", "reason"])
        .orderBy("id")
        .execute();
    }

    function noted() {
      return db
        .selectFrom("cost_left_conversation")
        .select(["conversation_id", "left_at"])
        .orderBy("id")
        .execute();
    }

    function cursors() {
      return db
        .selectFrom("cost_cursor")
        .select(["read_at", "settled"])
        .execute();
    }

    async function settles(settling: Partial<CostSettling>): Promise<void> {
      await costs.settle({
        at: QUARTER_PAST,
        read: [],
        spaces: [],
        gaps: [],
        closed: [],
        ...settling,
      });
    }

    it("keeps one gap for a session and a conversation, and closes the one asked alone", async () => {
      const other = gap({ conversationId: "other" });
      await settles({
        gaps: [gap(), other],
        spaces: [{ orgId: "acme", countedSince: SINCE }],
      });
      await settles({
        gaps: [gap({ reason: "read-failed" })],
        closed: [gap(), other],
      });

      expect(await gaps()).toEqual([
        {
          session_id: "session",
          conversation_id: "conversation",
          org_id: "acme",
          reason: "read-failed",
        },
      ]);
      expect(await spaces()).toEqual([
        { org_id: "acme", counted_since: SINCE },
      ]);
    });

    it("marks a conversation read to its end, until a new reading goes further", async () => {
      const read = { conversationFile: "/a.jsonl", cursor: "one", at: NINE };
      await costs.record({ entries: [], spaces: [], reads: [read] });
      await settles({ read: ["/a.jsonl", "/unknown.jsonl"] });
      expect(await cursors()).toEqual([
        { read_at: QUARTER_PAST, settled: true },
      ]);

      await costs.record({ entries: [], spaces: [], reads: [read] });
      expect(await cursors()).toEqual([{ read_at: NINE, settled: false }]);
    });

    it("keeps a conversation left once, until a reading begun after that settles it", async () => {
      const left = {
        taskId: "task",
        sessionId: "session",
        conversationId: "conversation",
        conversationFile: "/a.jsonl",
        leftAt: NINE,
      };
      await costs.noteLeft(left);
      await costs.noteLeft({ ...left, leftAt: QUARTER_PAST });
      await costs.noteLeft({ ...left, conversationId: "other" });
      expect(await noted()).toEqual([
        { conversation_id: "conversation", left_at: QUARTER_PAST },
        { conversation_id: "other", left_at: NINE },
      ]);

      await settles({ closed: [left], at: NINE });
      await settles({ closed: [left], at: QUARTER_PAST });
      expect(await noted()).toHaveLength(2);

      await settles({
        closed: [left],
        at: new Date(QUARTER_PAST.getTime() + 1),
      });
      expect(await noted()).toEqual([
        { conversation_id: "other", left_at: NINE },
      ]);
    });

    it("leaves what is known of a task in its organisation until the task is moved", async () => {
      await costs.record({
        entries: [entry({ id: "a", place: { owner: ACME, taskId: "task" } })],
        spaces: [],
        reads: [],
      });
      await settles({ gaps: [gap({ owner: ACME })] });

      await costs.record({
        entries: [
          entry({ id: "b", place: { owner: PERSONAL, taskId: "task" } }),
        ],
        spaces: [],
        reads: [],
      });
      await settles({ gaps: [gap({ owner: PERSONAL })] });

      expect((await costs.getById("b"))?.place.owner).toEqual(ACME);
      expect(await gaps()).toMatchObject([{ org_id: "acme" }]);
    });

    it("moves the gaps with their task, and out of an organisation left", async () => {
      await settles({ gaps: [gap({ owner: PERSONAL })] });
      await costs.moveTask("task", ACME);
      expect(await gaps()).toMatchObject([{ org_id: "acme" }]);

      await costs.leaveOrganisation("acme", PERSONAL);
      expect(await gaps()).toMatchObject([{ org_id: "personal" }]);
    });

    it("lists the entries with no price, a page at a time", async () => {
      await costs.save([
        entry({ id: "a", nanos: null }),
        entry({ id: "b", nanos: 1 }),
        entry({ id: "c", nanos: null }),
      ]);

      const first = await costs.findUnpriced({ after: "", limit: 1 });
      const second = await costs.findUnpriced({ after: "a", limit: 5 });

      expect(first.map(({ id }) => id)).toEqual(["a"]);
      expect(second.map(({ id }) => id)).toEqual(["c"]);
    });
  },
);
