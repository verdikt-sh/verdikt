import { appendFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import {
  type AccountConversations,
  AgentAccountService,
} from "@repo/core/modules/agent-account/agent-account.service";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import { CostCatchUpService } from "@repo/core/modules/cost/services/cost-catch-up/cost-catch-up.service";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import {
  callLines,
  compactedLine,
} from "@repo/core/test-utils/claude-compaction-testing";
import {
  bootCostAccounts,
  type CostAccountBed,
} from "@repo/core/test-utils/cost-account-testing";
import {
  claudeReplyLine,
  giveTaskTo,
  hearsSession,
  replyTokens,
  sessionEventsWritten,
  startCostSession,
  workCostSession,
} from "@repo/core/test-utils/cost-testing";
import {
  createFlowTask,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const FIRST = "0190a3c2-7b1e-7c00-9000-000000000001";
const SECOND = "0190a3c2-7b1e-7c00-9000-000000000002";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-000000000001";
const EARLIER = "4b1f6c1e-2c4d-4e5f-8a9b-000000000002";
const ACME = { orgId: "acme", owner: "me-at-acme" };

function at(time: string): Date {
  return new Date(`2026-12-24T${time}.000Z`);
}

function fileIn(folder: string, conversationId = CONVERSATION): string {
  return join(folder, "-work", `${conversationId}.jsonl`);
}

async function says(
  file: string,
  { id, time }: { id: string; time: string },
): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await appendFile(
    file,
    claudeReplyLine(replyTokens({ id: `claude:${id}`, at: at(time) })),
  );
}

async function compacts(file: string, time: string): Promise<void> {
  const calls = join(
    dirname(file),
    basename(file, ".jsonl"),
    "subagents",
    "model-calls",
  );
  await mkdir(calls, { recursive: true });
  await appendFile(file, compactedLine(at(time).toISOString()));
  await appendFile(
    join(calls, "calls.jsonl.record"),
    callLines("compaction", { at: at(time).toISOString() }),
  );
}

describe("ConversationReadingService, with an account for each space", () => {
  let bed: FlowBed;
  let root: string;
  let own: AccountConversations;
  let work: AccountConversations;
  let workId: string;
  let startsOn: CostAccountBed["startsOn"];

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-cost-accounts-"));
    ({ bed, own, work, workId, startsOn } = await bootCostAccounts(root));
    bed.clock.set(at("12:00:00"));
    await bed.module.get(CostCatchUpService).run();
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      id: TASK,
      orgId: null,
      prompt: "Fix the login",
      session: firstSessionOf(TASK),
    });
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(root, { recursive: true, force: true });
  });

  function accounts(): AgentAccountService {
    return bed.module.get(AgentAccountService, { strict: false });
  }

  async function started(
    id: string,
    { file, startedAt }: { file: string | null; startedAt: Date },
  ): Promise<void> {
    await startCostSession(bed.module, {
      id,
      taskId: TASK,
      conversationId: CONVERSATION,
      conversationFile: file,
      startedAt,
    });
  }

  async function replyEnded(sessionId: string): Promise<void> {
    hearsSession(bed.module, {
      id: sessionId,
      conversationId: CONVERSATION,
      event: "Stop",
      at: bed.clock.now(),
    });
    await workCostSession(bed.module, { id: sessionId, at: bed.clock.now() });
    bed.events.publish(
      new SessionReplyEndedEvent(TASK, sessionId, null, null, null, null),
    );
    await bed.module.get(CostQueueService).settled();
    bed.clock.advance(1500);
    await bed.module.get(CostQueueService).settled();
  }

  function catchUp(): Promise<void> {
    bed.clock.advance(1000);
    return bed.module.get(CostCatchUpService).run();
  }

  function db(): CostDb {
    return bed.module.get<symbol, CostDb>(COST_DB);
  }

  function counted() {
    return db()
      .selectFrom("cost_entry")
      .innerJoin("cost_place", "cost_place.id", "cost_entry.place_id")
      .select(["cost_entry.id", "cost_place.session_id", "cost_place.org_id"])
      .orderBy("cost_entry.id")
      .execute();
  }

  async function countedIds(): Promise<string[]> {
    return (await counted()).map(({ id }) => id.replace("claude:", ""));
  }

  function gaps() {
    return db()
      .selectFrom("cost_gap")
      .select(["session_id", "reason", "missing"])
      .execute();
  }

  it("goes on counting a session that starts on another account, its compaction too, and counts nothing twice", async () => {
    await says(fileIn(own.folder), { id: "a", time: "09:00:05" });
    await compacts(fileIn(own.folder), "09:30:00");
    await started(FIRST, {
      file: fileIn(own.folder),
      startedAt: at("09:00:00"),
    });
    await replyEnded(FIRST);
    expect(await countedIds()).toEqual(["a", "compaction"]);

    await startsOn(FIRST, work);
    await says(fileIn(work.folder), { id: "b", time: "12:00:01" });
    await replyEnded(FIRST);

    expect(await countedIds()).toEqual(["a", "b", "compaction"]);
    expect(await gaps()).toEqual([]);

    await startsOn(FIRST, own);
    await says(fileIn(own.folder), { id: "c", time: "12:00:03" });
    await replyEnded(FIRST);

    expect(await countedIds()).toEqual(["a", "b", "c", "compaction"]);
    expect(await gaps()).toEqual([]);
  });

  it("gives what is said after a task moved to the organisation, with what was said before", async () => {
    await says(fileIn(own.folder), { id: "a", time: "09:00:05" });
    await started(FIRST, {
      file: fileIn(own.folder),
      startedAt: at("09:00:00"),
    });
    await replyEnded(FIRST);

    await giveTaskTo(bed.module, { taskId: TASK, ...ACME });
    bed.events.publish(
      new TaskMovedToOrganisationEvent(
        TASK,
        { orgId: "personal", owner: "me" },
        ACME,
      ),
    );
    await startsOn(FIRST, work);
    await says(fileIn(work.folder), { id: "b", time: "12:00:01" });
    await replyEnded(FIRST);

    expect(await counted()).toEqual([
      { id: "claude:a", session_id: FIRST, org_id: "acme" },
      { id: "claude:b", session_id: FIRST, org_id: "acme" },
    ]);
  });

  it("reads what a session has now, when the app stopped with a gap of its conversation on the former account", async () => {
    const former = fileIn(own.folder);
    await says(former, { id: "a", time: "09:00:05" });
    await appendFile(former, '{"kind":"answer"}\n');
    await started(FIRST, { file: former, startedAt: at("09:00:00") });
    await replyEnded(FIRST);
    expect(await gaps()).toHaveLength(1);

    await startsOn(FIRST, work);
    await says(fileIn(work.folder), { id: "b", time: "12:00:01" });
    hearsSession(bed.module, {
      id: FIRST,
      conversationId: CONVERSATION,
      event: "Stop",
      at: at("12:00:01"),
    });
    await workCostSession(bed.module, { id: FIRST, at: at("12:00:01") });
    await catchUp();

    expect(await countedIds()).toEqual(["a", "b"]);
    expect(await gaps()).toEqual([]);
  });

  it("reads each file of a conversation two sessions share on two accounts, and says no gap for either", async () => {
    await says(fileIn(own.folder), { id: "a", time: "11:59:59" });
    await started(FIRST, {
      file: fileIn(own.folder),
      startedAt: at("09:00:00"),
    });
    await startsOn(FIRST, own);
    await replyEnded(FIRST);
    await started(SECOND, {
      file: fileIn(own.folder),
      startedAt: at("12:00:02"),
    });
    await startsOn(SECOND, work);
    bed.clock.advance(60_000);
    await says(fileIn(work.folder), { id: "b", time: "12:01:00" });
    await replyEnded(SECOND);

    bed.clock.advance(1000);
    await workCostSession(bed.module, { id: FIRST, at: bed.clock.now() });
    await catchUp();

    expect(await counted()).toMatchObject([
      { id: "claude:a", session_id: FIRST },
      { id: "claude:b", session_id: SECOND },
    ]);
    expect(await gaps()).toEqual([]);
  });

  it("counts a conversation its session left on another account, removed since", async () => {
    await started(FIRST, { file: null, startedAt: at("09:00:00") });
    await says(fileIn(work.folder, EARLIER), { id: "a", time: "09:00:05" });
    hearsSession(bed.module, {
      id: FIRST,
      conversationId: EARLIER,
      event: "Stop",
      at: at("09:00:06"),
      file: fileIn(work.seenAs, EARLIER),
    });
    await sessionEventsWritten(bed.module, 1);
    await accounts().remove({ accountId: workId });

    await catchUp();

    expect(await countedIds()).toEqual(["a"]);
    expect(await gaps()).toEqual([]);
  });
});
