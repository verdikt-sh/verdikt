import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  TOKEN_SOURCE_LINES_AT_ONCE,
  TOKEN_SOURCES,
} from "@repo/core/modules/cost/adapters/token-source/token-source.port";
import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import { CostCatchUpService } from "@repo/core/modules/cost/services/cost-catch-up/cost-catch-up.service";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import { CostWatchService } from "@repo/core/modules/cost/services/cost-watch/cost-watch.service";
import { SessionConversationLeftEvent } from "@repo/core/modules/session/domain/session/session-conversation-left.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  claudeReplyLine,
  claudeTokenSource,
  costPlace,
  forgetSessionEvents,
  hearsSession,
  moveCostSession,
  replyTokens,
  sessionEventsWritten,
  startCostSession,
  workCostSession,
} from "@repo/core/test-utils/cost-testing";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2026-12-24T12:00:00.000Z");
const REPLIED = new Date("2026-12-24T11:59:58.000Z");
const START = new Date("2026-12-24T09:00:00.000Z");
const LONG = TOKEN_SOURCE_LINES_AT_ONCE * 2 + 10;

function uuid(kind: string, index: number): string {
  return `0190a3c2-7b1e-7c00-${kind}-${String(index).padStart(12, "0")}`;
}

function linesOf(index: number, replies: number): string {
  return Array.from({ length: replies }, (_, at) =>
    claudeReplyLine(
      replyTokens({
        id: `claude:${String(index)}-${String(at)}`,
        at: REPLIED,
      }),
    ),
  ).join("");
}

describe("CostCatchUpService", () => {
  const claude = claudeTokenSource();
  let bed: FlowBed;
  let root: string;
  let catchUp: CostCatchUpService;
  let costs: CostEntryRepositoryPort;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-cost-catch-up-"));
    bed = await bootFlows({
      imports: [CoreCostModule],
      overrides: [
        { provide: TOKEN_SOURCES, useValue: { claude, codex: null } },
      ],
    });
    bed.clock.set(NOW);
    catchUp = bed.module.get(CostCatchUpService);
    await catchUp.run();
    costs = bed.module.get<symbol, CostEntryRepositoryPort>(
      COST_ENTRY_REPOSITORY,
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(root, { recursive: true, force: true });
  });

  function fileOf(index: number): string {
    return join(root, `${uuid("8000", index)}.jsonl`);
  }

  async function session(
    index: number,
    { replies, startedAt = START }: { replies: number; startedAt?: Date },
  ): Promise<void> {
    await writeFile(fileOf(index), linesOf(index, replies));
    await startCostSession(bed.module, {
      id: uuid("9000", index),
      taskId: uuid("a000", index),
      conversationId: uuid("8000", index),
      conversationFile: fileOf(index),
      startedAt,
    });
  }

  function db(): CostDb {
    return bed.module.get<symbol, CostDb>(COST_DB);
  }

  async function counted(): Promise<number> {
    return (await costs.findAll()).length;
  }

  function reasons() {
    return db().selectFrom("cost_gap").select("reason").execute();
  }

  async function repliedElsewhere(
    index: number,
    {
      conversation,
      file,
      at = NOW,
    }: { conversation: number; file: string; at?: Date },
  ): Promise<void> {
    await mkdir(dirname(file), { recursive: true });
    hearsSession(bed.module, {
      id: uuid("9000", index),
      conversationId: uuid("8000", conversation),
      event: "UserPromptSubmit",
      at: at < START ? at : START,
      file,
    });
    hearsSession(bed.module, {
      id: uuid("9000", index),
      conversationId: uuid("8000", conversation),
      event: "Stop",
      at,
      file,
    });
  }

  function projectFile(index: number): string {
    return join(root, "projects", "-work", `${uuid("8000", index)}.jsonl`);
  }

  function replied(index: number): void {
    hearsSession(bed.module, {
      id: uuid("9000", index),
      conversationId: uuid("8000", index),
      event: "Stop",
      at: NOW,
    });
  }

  function spans() {
    return db()
      .selectFrom("cost_gap")
      .select(["reason", "missing", "from_at", "to_at"])
      .execute();
  }

  function stopsAfter(writes: number): void {
    const record = costs.record.bind(costs);
    let done = 0;
    vi.spyOn(costs, "record").mockImplementation(async (recording) => {
      await record(recording);
      done += 1;
      if (done === writes) {
        vi.spyOn(bed.module.get(CostQueueService), "isClosed").mockReturnValue(
          true,
        );
      }
    });
  }

  it("reads the sessions of the last thirty days nobody read, and not the older ones", async () => {
    await session(1, { replies: 2 });
    await session(2, { replies: 3 });
    await session(3, {
      replies: 1,
      startedAt: new Date("2026-11-20T00:00:00.000Z"),
    });

    await catchUp.run();

    expect(await counted()).toBe(5);
    expect(await reasons()).toEqual([]);
  });

  it("reads nothing again at the next start, but a session that worked since", async () => {
    await session(1, { replies: 1 });
    await session(2, { replies: 1 });
    await catchUp.run();
    const readings = vi.spyOn(claude, "readings");
    await catchUp.run();
    expect(readings).not.toHaveBeenCalled();

    await appendFile(
      fileOf(2),
      claudeReplyLine(replyTokens({ id: "claude:late" })),
    );
    bed.clock.advance(1000);
    await workCostSession(bed.module, {
      id: uuid("9000", 2),
      at: bed.clock.now(),
    });
    await catchUp.run();

    expect(readings).toHaveBeenCalledOnce();
    expect(await counted()).toBe(3);
  });

  it("tells who watches the costs of the replies and of the gaps it found, and of nothing when it found none", async () => {
    const changed = vi.spyOn(bed.module.get(CostWatchService), "changed");
    await catchUp.run();
    expect(changed).not.toHaveBeenCalled();

    await session(1, { replies: 2 });
    await catchUp.run();
    expect(changed).toHaveBeenCalledOnce();

    await session(2, { replies: 0 });
    await rm(fileOf(2));
    replied(2);
    await sessionEventsWritten(bed.module, 1);
    bed.clock.advance(1000);
    await catchUp.run();
    expect(await reasons()).not.toEqual([]);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("goes on after a stop in the middle of a long conversation, and loses and doubles nothing", async () => {
    await session(1, { replies: LONG });
    await session(2, { replies: 2 });
    stopsAfter(1);
    await catchUp.run();
    expect(await counted()).toBe(TOKEN_SOURCE_LINES_AT_ONCE);
    expect(await reasons()).toEqual([]);

    vi.restoreAllMocks();
    await catchUp.run();

    expect(await counted()).toBe(LONG + 2);
    const { replies } = await db()
      .selectFrom("cost_slot")
      .select(({ fn }) => fn.sum<number>("replies").as("replies"))
      .executeTakeFirstOrThrow();
    expect(replies).toBe(LONG + 2);
  });

  it("reads again a conversation that got a reply while the app stopped in the same batch", async () => {
    await session(1, { replies: 1 });
    await session(2, { replies: LONG });
    const record = costs.record.bind(costs);
    vi.spyOn(costs, "record").mockImplementationOnce(async (recording) => {
      await record(recording);
      bed.clock.advance(1000);
      await appendFile(
        fileOf(1),
        claudeReplyLine(replyTokens({ id: "claude:late" })),
      );
      await workCostSession(bed.module, {
        id: uuid("9000", 1),
        at: bed.clock.now(),
      });
      bed.clock.advance(1000);
      vi.spyOn(bed.module.get(CostQueueService), "isClosed").mockReturnValue(
        true,
      );
    });
    await catchUp.run();

    vi.restoreAllMocks();
    await catchUp.run();

    expect(await counted()).toBe(1 + LONG + 1);
  });

  it("reads on a conversation that got a reply then was left while the app stopped in the same batch", async () => {
    await session(1, { replies: 1 });
    await session(2, { replies: LONG });
    const record = costs.record.bind(costs);
    vi.spyOn(costs, "record").mockImplementationOnce(async (recording) => {
      await record(recording);
      await appendFile(
        fileOf(1),
        claudeReplyLine(replyTokens({ id: "claude:late" })),
      );
      bed.clock.advance(1000);
      await moveCostSession(bed.module, {
        id: uuid("9000", 1),
        conversationId: uuid("8000", 9),
        at: bed.clock.now(),
      });
      bed.events.publish(
        new SessionConversationLeftEvent(
          uuid("a000", 1),
          uuid("9000", 1),
          uuid("8000", 1),
          fileOf(1),
        ),
      );
      vi.spyOn(bed.module.get(CostQueueService), "isClosed").mockReturnValue(
        true,
      );
    });
    await catchUp.run();
    await bed.module.get(CostQueueService).settled();

    vi.restoreAllMocks();
    bed.clock.advance(1000);
    await catchUp.run();
    expect(await counted()).toBe(1 + LONG + 1);

    const readings = vi.spyOn(claude, "readings");
    bed.clock.advance(1000);
    await catchUp.run();
    expect(readings).not.toHaveBeenCalled();
  });

  it("counts the conversations its session left before anything was counted, and says the ones it cannot find", async () => {
    bed.shell.launchEnv = { ...bed.shell.launchEnv, CLAUDE_CONFIG_DIR: root };
    await session(1, { replies: 1 });
    const found = projectFile(7);
    const gone = projectFile(8);
    const strange = join(root, "elsewhere", `${uuid("8000", 9)}.jsonl`);
    await repliedElsewhere(1, { conversation: 7, file: found });
    await repliedElsewhere(1, { conversation: 8, file: gone });
    await repliedElsewhere(1, { conversation: 9, file: strange });
    await repliedElsewhere(1, {
      conversation: 6,
      file: projectFile(6),
      at: new Date("2026-11-20T00:00:00.000Z"),
    });
    await sessionEventsWritten(bed.module, 8);
    await writeFile(found, linesOf(7, 3));
    await writeFile(strange, linesOf(9, 5));

    bed.clock.advance(1000);
    await catchUp.run();

    expect(await counted()).toBe(1 + 3);
    await expect(
      db()
        .selectFrom("cost_gap")
        .select(["conversation_id", "reason", "missing"])
        .orderBy("conversation_id")
        .execute(),
    ).resolves.toEqual([
      {
        conversation_id: uuid("8000", 8),
        reason: "file-gone",
        missing: "part",
      },
      {
        conversation_id: uuid("8000", 9),
        reason: "agent-reports-nothing",
        missing: "part",
      },
    ]);

    const readings = vi.spyOn(claude, "readings");
    await catchUp.run();
    expect(readings.mock.calls.map(([file]) => file)).toEqual([gone]);
  });

  it("gives what a session said before it left a conversation to it, not to the one that resumed it since in another task", async () => {
    bed.shell.launchEnv = { ...bed.shell.launchEnv, CLAUDE_CONFIG_DIR: root };
    const shared = projectFile(1);
    for (const index of Array.from({ length: 60 }, (_, at) => at + 1)) {
      await session(index, { replies: 0 });
    }
    await repliedElsewhere(1, { conversation: 1, file: shared });
    await sessionEventsWritten(bed.module, 2);
    await writeFile(shared, linesOf(1, 1));
    await moveCostSession(bed.module, {
      id: uuid("9000", 1),
      conversationId: uuid("8000", 99),
      at: NOW,
    });
    hearsSession(bed.module, {
      id: uuid("9000", 60),
      conversationId: uuid("8000", 60),
      event: "UserPromptSubmit",
      at: START,
    });
    hearsSession(bed.module, {
      id: uuid("9000", 60),
      conversationId: uuid("8000", 1),
      event: "UserPromptSubmit",
      at: NOW,
    });
    await moveCostSession(bed.module, {
      id: uuid("9000", 60),
      conversationId: uuid("8000", 1),
      conversationFile: shared,
      at: NOW,
    });

    bed.clock.advance(1000);
    await catchUp.run();

    const [entry] = await costs.findAll();
    expect(entry?.place).toMatchObject({
      sessionId: uuid("9000", 1),
      taskId: uuid("a000", 1),
    });
  });

  it("says the part a session said in a format it does not know, after replies it counted, and keeps saying it", async () => {
    await session(1, { replies: 1 });
    await catchUp.run();
    bed.clock.advance(60_000);
    await appendFile(fileOf(1), '{"kind":"answer"}\n');
    hearsSession(bed.module, {
      id: uuid("9000", 1),
      conversationId: uuid("8000", 1),
      event: "Stop",
      at: bed.clock.now(),
    });
    await workCostSession(bed.module, {
      id: uuid("9000", 1),
      at: bed.clock.now(),
    });

    await catchUp.run();
    const part = {
      reason: "format-unknown",
      missing: "part",
      from_at: REPLIED,
      to_at: bed.clock.now(),
    };
    expect(await spans()).toEqual([part]);

    await catchUp.run();
    await forgetSessionEvents(bed.module);
    await catchUp.run();
    expect(await spans()).toEqual([part]);
  });

  it("says the part a compaction took when no file tells its tokens", async () => {
    await session(1, { replies: 1 });
    const compacted = {
      type: "system",
      subtype: "compact_boundary",
      timestamp: NOW.toISOString(),
      compactMetadata: { trigger: "manual", durationMs: 1000 },
    };
    await appendFile(fileOf(1), `${JSON.stringify(compacted)}\n`);

    await catchUp.run();

    expect(await counted()).toBe(1);
    expect(await spans()).toEqual([
      {
        reason: "format-unknown",
        missing: "part",
        from_at: new Date(NOW.getTime() - 1000),
        to_at: NOW,
      },
    ]);
  });

  it("reads on a conversation its session left just before the app stopped", async () => {
    await session(1, { replies: LONG });
    stopsAfter(1);
    await catchUp.run();
    await moveCostSession(bed.module, {
      id: uuid("9000", 1),
      conversationId: uuid("8000", 9),
      at: NOW,
    });
    bed.events.publish(
      new SessionConversationLeftEvent(
        uuid("a000", 1),
        uuid("9000", 1),
        uuid("8000", 1),
        fileOf(1),
      ),
    );
    await bed.module.get(CostQueueService).settled();
    expect(await counted()).toBe(TOKEN_SOURCE_LINES_AT_ONCE);

    vi.restoreAllMocks();
    bed.clock.advance(1000);
    await catchUp.run();
    expect(await counted()).toBe(LONG);

    const readings = vi.spyOn(claude, "readings");
    await catchUp.run();
    expect(readings).not.toHaveBeenCalled();
  });

  it("keeps the gap of a format it does not know once the log of its session is gone, until a reply is counted", async () => {
    await session(1, { replies: 0 });
    await writeFile(fileOf(1), '{"kind":"answer"}\n');
    replied(1);
    await catchUp.run();
    expect(await reasons()).toEqual([{ reason: "format-unknown" }]);

    await forgetSessionEvents(bed.module);
    await catchUp.run();
    expect(await reasons()).toEqual([{ reason: "format-unknown" }]);

    await appendFile(fileOf(1), linesOf(1, 1));
    await catchUp.run();
    expect(await reasons()).toEqual([]);
  });

  it("keeps the gap of a format it does not know once the file is deleted", async () => {
    await session(1, { replies: 0 });
    await writeFile(fileOf(1), '{"kind":"answer"}\n');
    replied(1);
    await catchUp.run();
    await rm(fileOf(1));

    bed.clock.advance(60_000);
    await catchUp.run();
    await catchUp.run();

    expect(await reasons()).toEqual([{ reason: "file-gone" }]);
  });

  it("reads what a reply left to its second reading when the app stopped between the two", async () => {
    await session(1, { replies: 1 });
    bed.clock.advance(1000);
    bed.events.publish(
      new SessionReplyEndedEvent(
        uuid("a000", 1),
        uuid("9000", 1),
        null,
        null,
        null,
        null,
      ),
    );
    await bed.module.get(CostQueueService).settled();
    await appendFile(
      fileOf(1),
      claudeReplyLine(replyTokens({ id: "claude:late" })),
    );

    await catchUp.run();

    expect(await counted()).toBe(2);
  });

  it("says a deleted conversation is missing, never zero, and closes the gap once its file is back", async () => {
    await session(1, { replies: 2 });
    await rm(fileOf(1));
    replied(1);
    await catchUp.run();
    expect(await counted()).toBe(0);
    expect(await reasons()).toEqual([{ reason: "file-gone" }]);

    await writeFile(fileOf(1), linesOf(1, 2));
    await catchUp.run();
    expect(await counted()).toBe(2);
    expect(await reasons()).toEqual([]);
  });

  it("finds the file of a conversation its session left since", async () => {
    await session(1, { replies: 1 });
    await rm(fileOf(1));
    replied(1);
    await catchUp.run();
    await moveCostSession(bed.module, {
      id: uuid("9000", 1),
      conversationId: uuid("8000", 9),
      at: NOW,
    });
    await writeFile(fileOf(1), linesOf(1, 1));

    await catchUp.run();

    expect(await counted()).toBe(1);
  });

  it("records the others of a batch when the costs of one cannot be written", async () => {
    await session(1, { replies: 1 });
    await session(2, { replies: 1 });
    await session(3, { replies: 1 });
    replied(2);
    const record = costs.record.bind(costs);
    vi.spyOn(costs, "record").mockImplementation(async (recording) => {
      if (recording.entries.some(({ id }) => id.startsWith("claude:2-"))) {
        throw new Error("refused");
      }
      await record(recording);
    });

    await catchUp.run();

    expect((await costs.findAll()).map(({ id }) => id)).toEqual([
      "claude:1-0",
      "claude:3-0",
    ]);
    expect(await reasons()).toEqual([{ reason: "read-failed" }]);
  });

  it("lists the subagents of a conversation once, however many readings it takes", async () => {
    await session(1, { replies: LONG });
    const folder = join(root, uuid("8000", 1), "subagents");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "agent-a1.jsonl"), linesOf(2, 3));
    const readings = vi.spyOn(claude, "readings");

    await catchUp.run();

    expect(readings).toHaveBeenCalledOnce();
    expect(await counted()).toBe(LONG + 3);
  });

  it("prices the replies whose model had no price, now that the catalog holds it", async () => {
    const known = CostEntryAggregate.record({
      place: costPlace(),
      reply: replyTokens({ id: "claude:known" }),
    });
    const unknown = CostEntryAggregate.record({
      place: costPlace({ model: "claude-unheard-of" }),
      reply: replyTokens({ id: "claude:unknown", model: "claude-unheard-of" }),
    });
    await costs.save([known, unknown]);

    await catchUp.run();

    expect((await costs.getById("claude:known"))?.usdNanos).toBe(6_000_000);
    expect((await costs.getById("claude:unknown"))?.usdNanos).toBeNull();
    await expect(
      db()
        .selectFrom("cost_slot")
        .select(["usd_nanos", "unpriced_replies"])
        .orderBy("usd_nanos")
        .execute(),
    ).resolves.toEqual([
      { usd_nanos: 0, unpriced_replies: 1 },
      { usd_nanos: 6_000_000, unpriced_replies: 0 },
    ]);
  });

  it("gives the costs and the gaps of a task to its owner of today, when its move was missed", async () => {
    await session(1, { replies: 1 });
    await session(2, { replies: 1 });
    await rm(fileOf(2));
    replied(2);
    await catchUp.run();
    const taskIds = [uuid("a000", 1), uuid("a000", 2)];
    const owner = { orgId: "acme", owner: "me-at-acme" };
    const tasks = bed.module.get(TaskService);
    vi.spyOn(tasks, "owners").mockResolvedValue(
      taskIds.map((taskId) => ({ taskId, ...owner })),
    );
    const facts = {
      ...owner,
      mine: true,
      title: "Fix the login",
      repoName: "platform",
      listed: true,
    };
    vi.spyOn(tasks, "factsOf").mockImplementation((ids) =>
      Promise.resolve(new Map(ids?.map((id) => [id, facts]))),
    );

    await catchUp.run();

    const places = await db()
      .selectFrom("cost_place")
      .select(["org_id", "member_id"])
      .execute();
    const gaps = await db()
      .selectFrom("cost_gap")
      .select(["org_id", "member_id"])
      .execute();
    expect([...places, ...gaps]).toEqual([
      { org_id: "acme", member_id: "me-at-acme" },
      { org_id: "acme", member_id: "me-at-acme" },
    ]);
  });
});
