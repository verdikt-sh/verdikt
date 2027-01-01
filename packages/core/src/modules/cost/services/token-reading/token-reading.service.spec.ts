import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import type {
  AgentTokenSource,
  ReplyTokens,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import {
  COST_ENTRY_REPOSITORY,
  type CostEntryRepositoryPort,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import { CostCatchUpService } from "@repo/core/modules/cost/services/cost-catch-up/cost-catch-up.service";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import {
  type FlowCostStep,
  FlowService,
} from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ConversationCameBackEvent } from "@repo/core/modules/session/domain/session/conversation-came-back.event";
import { SessionConversationLeftEvent } from "@repo/core/modules/session/domain/session/session-conversation-left.event";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { SessionSubagentEndedEvent } from "@repo/core/modules/session/domain/session/session-subagent-ended.event";
import type { AgentName } from "@repo/core/modules/session/session.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { TaskReturnedToPersonalEvent } from "@repo/core/modules/task/domain/task/task-returned-to-personal.event";
import {
  claudeReplyLine,
  claudeTokenSource,
  readsClaudeFrom,
  forgetSessionEvents,
  giveTaskTo,
  type HeardEventInput,
  hearsSession,
  moveCostSession,
  replyTokens,
  startCostSession,
} from "@repo/core/test-utils/cost-testing";
import {
  bootFlows,
  createFlowTask,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";
const FIRST = "0190a3c2-7b1e-7c00-9000-000000000001";
const SECOND = "0190a3c2-7b1e-7c00-9000-000000000002";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-000000000001";
const OTHER_CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-000000000002";
const ACME = { orgId: "acme", owner: "me-at-acme" };

function at(time: string): Date {
  return new Date(`2026-12-24T${time}.000Z`);
}

const NOW = at("12:00:00");
const LONG_ENOUGH_MS = 200;

describe("TokenReadingService", () => {
  let bed: FlowBed;
  let root: string;
  let file: string;
  let queue: CostQueueService;
  let source: AgentTokenSource;
  let costs: CostEntryRepositoryPort;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-token-reading-"));
    file = join(root, `${CONVERSATION}.jsonl`);
    source = claudeTokenSource();
    bed = await bootFlows({
      imports: [CoreCostModule],
      overrides: [readsClaudeFrom(source)],
    });
    bed.clock.set(NOW);
    await bed.module.get(CostCatchUpService).run();
    queue = bed.module.get(CostQueueService);
    costs = bed.module.get<symbol, CostEntryRepositoryPort>(
      COST_ENTRY_REPOSITORY,
    );
    await createTask(TASK);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(root, { recursive: true, force: true });
  });

  async function createTask(id: string): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      id,
      orgId: null,
      prompt: "Fix the login",
      session: firstSessionOf(id),
    });
  }

  async function startedSession(
    id: string,
    {
      taskId = TASK,
      conversationId = CONVERSATION,
      startedAt = at("09:00:00"),
      conversationFile = file,
      agent = "claude",
    }: {
      taskId?: string;
      conversationId?: string;
      startedAt?: Date;
      conversationFile?: string | null;
      agent?: AgentName;
    } = {},
  ): Promise<void> {
    await startCostSession(bed.module, {
      id,
      taskId,
      conversationId,
      conversationFile,
      startedAt,
      agent,
    });
  }

  function says(...replies: Partial<ReplyTokens>[]): Promise<void> {
    return appendFile(
      file,
      replies.map((reply) => claudeReplyLine(replyTokens(reply))).join(""),
    );
  }

  async function replyEnded(sessionId: string): Promise<void> {
    await told(
      new SessionReplyEndedEvent(TASK, sessionId, null, null, null, null),
    );
  }

  async function told(event: object): Promise<void> {
    bed.events.publish(event);
    await queue.settled();
  }

  async function entries(): Promise<CostEntryAggregate[]> {
    return costs.findAll();
  }

  async function counted(): Promise<[string, string][]> {
    return (await entries()).map(({ id, place }) => [id, place.sessionId]);
  }

  async function readAgain(): Promise<void> {
    bed.clock.advance(1500);
    await queue.settled();
  }

  function hears(id: string, event: HeardEventInput["event"]): void {
    hearsSession(bed.module, {
      id,
      conversationId: CONVERSATION,
      event,
      at: NOW,
    });
  }

  function gaps() {
    return costDb()
      .selectFrom("cost_gap")
      .select(["session_id", "reason", "missing"])
      .orderBy("session_id")
      .execute();
  }

  function costDb(): CostDb {
    return bed.module.get<symbol, CostDb>(COST_DB);
  }

  function ownTask(owner: typeof ACME): Promise<void> {
    return giveTaskTo(bed.module, { taskId: TASK, ...owner });
  }

  async function owners(): Promise<object[]> {
    return (await entries()).map(({ place }) => place.owner);
  }

  function prompted(
    id: string,
    { conversationId, time }: { conversationId: string; time: string },
  ): void {
    hearsSession(bed.module, {
      id,
      conversationId,
      event: "UserPromptSubmit",
      at: at(time),
    });
  }

  async function replyEndedIn(
    taskId: string,
    sessionId: string,
  ): Promise<void> {
    await told(
      new SessionReplyEndedEvent(taskId, sessionId, null, null, null, null),
    );
  }

  async function resumes(): Promise<void> {
    bed.clock.set(at("12:10:01"));
    await queue.settled();
    await moveCostSession(bed.module, {
      id: SECOND,
      conversationId: CONVERSATION,
      conversationFile: file,
      at: at("12:09:00"),
    });
    prompted(SECOND, { conversationId: CONVERSATION, time: "12:09:00" });
  }

  function gapPlaces() {
    return costDb()
      .selectFrom("cost_gap")
      .select([
        "session_id",
        "task_id",
        "org_id",
        "member_id",
        "from_at",
        "to_at",
      ])
      .orderBy("session_id")
      .execute();
  }

  async function placed(): Promise<object[]> {
    return (await entries()).map(({ id, place }) => ({
      id: id.replace("claude:", ""),
      sessionId: place.sessionId,
      taskId: place.taskId,
      orgId: place.owner.orgId,
    }));
  }

  function heard(time: string, event: HeardEventInput["event"]): void {
    hearsSession(bed.module, {
      id: FIRST,
      conversationId: CONVERSATION,
      event,
      at: at(time),
    });
  }

  async function readsAll(): Promise<string[]> {
    await replyEnded(FIRST);
    await readAgain();
    return (await counted()).map(([id]) => id);
  }

  it("records each reply once with its cost when a reply ends, then only what is new", async () => {
    await startedSession(FIRST);
    await says(
      { id: "claude:one", at: at("09:01:00") },
      { id: "claude:one", at: at("09:01:01") },
    );
    await replyEnded(FIRST);
    await says({ id: "claude:two", at: at("09:16:00") });
    await replyEnded(FIRST);

    const me = await bed.module.get(PreferenceService).writeIdentity(NOW, null);
    expect(await entries()).toMatchObject([
      {
        id: "claude:one",
        at: at("09:01:00"),
        usdNanos: 6_000_000,
        place: {
          owner: { orgId: me.orgId, memberId: me.owner },
          taskId: TASK,
          sessionId: FIRST,
          step: null,
          skill: null,
          agent: "claude",
          model: "claude-opus-5-6",
        },
      },
      { id: "claude:two" },
    ]);
    await expect(
      costDb().selectFrom("cost_slot").select("replies").execute(),
    ).resolves.toEqual([{ replies: 1 }, { replies: 1 }]);
  });

  it("raises a reply to its highest counts when its next line comes in a later reading", async () => {
    await startedSession(FIRST);
    const tokens = replyTokens().tokens;
    await says({ id: "claude:one", tokens: { ...tokens, output: 3 } });
    await replyEnded(FIRST);
    await says({ id: "claude:one", tokens: { ...tokens, output: 900 } });
    await told(new SessionSubagentEndedEvent(TASK, FIRST));

    const [entry] = await entries();
    expect(entry?.counted.tokens.output).toBe(900);
    expect(entry?.usdNanos).toBe(22_000_000);
  });

  it("reads the end of a line cut in the middle once it is written", async () => {
    await startedSession(FIRST);
    const line = claudeReplyLine(replyTokens({ id: "claude:one" }));
    await writeFile(file, line.slice(0, 50));
    await replyEnded(FIRST);
    expect(await entries()).toEqual([]);

    await appendFile(file, line.slice(50));
    await told(new SessionEndedEvent(TASK, FIRST, null));

    expect(await counted()).toEqual([["claude:one", FIRST]]);
  });

  it("counts a reply copied into a resumed conversation once, in the session that had it", async () => {
    await startedSession(FIRST);
    await says({ id: "claude:one", at: at("09:01:00") });
    await replyEnded(FIRST);

    const first = claudeReplyLine(
      replyTokens({ id: "claude:one", at: at("09:01:00") }),
    );
    file = join(root, `${OTHER_CONVERSATION}.jsonl`);
    await writeFile(file, first);
    await says({ id: "claude:two", at: at("10:01:00") });
    await startedSession(SECOND, {
      conversationId: OTHER_CONVERSATION,
      startedAt: at("10:00:00"),
    });
    await replyEnded(SECOND);

    expect(await counted()).toEqual([
      ["claude:one", FIRST],
      ["claude:two", SECOND],
    ]);
  });

  it("shares a conversation two sessions had in turn by the time each started", async () => {
    await startedSession(FIRST);
    await startedSession(SECOND, { startedAt: at("10:00:00") });
    await says(
      { id: "claude:one", at: at("09:59:59") },
      { id: "claude:two", at: at("10:00:00") },
    );
    await replyEnded(SECOND);

    expect(await counted()).toEqual([
      ["claude:one", FIRST],
      ["claude:two", SECOND],
    ]);
  });

  it("leaves out what a conversation said before its session, and more than thirty days ago", async () => {
    await startedSession(FIRST, {
      startedAt: new Date("2026-11-01T00:00:00.000Z"),
    });
    await says(
      { id: "claude:before", at: new Date("2026-10-31T00:00:00.000Z") },
      { id: "claude:old", at: new Date("2026-11-20T00:00:00.000Z") },
      { id: "claude:one", at: at("09:00:00") },
    );
    await replyEnded(FIRST);

    expect(await counted()).toEqual([["claude:one", FIRST]]);
  });

  it("reads the end of a conversation its session left with /clear", async () => {
    await startedSession(FIRST);
    await says({ id: "claude:one" });
    await moveCostSession(bed.module, {
      id: FIRST,
      conversationId: OTHER_CONVERSATION,
      at: NOW,
    });

    await told(
      new SessionConversationLeftEvent(TASK, FIRST, CONVERSATION, file),
    );

    expect(await counted()).toEqual([["claude:one", FIRST]]);
  });

  it("records nothing, and says nothing, for a session with no conversation file or not written yet", async () => {
    await startedSession(FIRST, { conversationFile: null });
    await startedSession(SECOND);
    await replyEnded(FIRST);
    await replyEnded(SECOND);
    await replyEnded("unknown");

    expect(await entries()).toEqual([]);
    expect(bed.logger.entries.filter(({ level }) => level === "error")).toEqual(
      [],
    );
  });

  it("keeps the step a session plays, its skill first, then the skill the agent names", async () => {
    const step: FlowCostStep = {
      runId: "run",
      seq: 1,
      attempt: 2,
      flow: "ship",
      flowPersonal: false,
      name: "review",
      skill: "review",
      skillPersonal: true,
    };
    vi.spyOn(bed.module.get(FlowService), "costStepsOf").mockResolvedValueOnce(
      new Map([[FIRST, step]]),
    );
    const levelOf = vi
      .spyOn(bed.module.get(SkillService), "levelOf")
      .mockResolvedValue("project");
    await startedSession(FIRST);
    await says({ id: "claude:one", at: at("09:01:00") });
    await replyEnded(FIRST);
    await says({ id: "claude:two", at: at("09:02:00"), skill: "deploy" });
    await replyEnded(FIRST);
    await says({ id: "claude:three", at: at("09:03:00"), skill: "deploy" });
    await replyEnded(FIRST);

    expect(
      (await entries()).map(({ place }) => [place.step, place.skill]),
    ).toEqual([
      [
        {
          runId: "run",
          seq: 1,
          attempt: 2,
          flow: "ship",
          flowPersonal: false,
          name: "review",
        },
        { name: "review", personal: true },
      ],
      [null, { name: "deploy", personal: false }],
      [null, { name: "deploy", personal: false }],
    ]);
    expect(levelOf).toHaveBeenCalledOnce();
  });

  it("takes the past costs of a task along when it moves to an organisation, comes back, or its organisation is left", async () => {
    const preferences = bed.module.get(PreferenceService);
    const me = await preferences.writeIdentity(NOW, null);
    await startedSession(FIRST);
    await says({ id: "claude:one" });
    await replyEnded(FIRST);

    await ownTask(ACME);
    await told(new TaskMovedToOrganisationEvent(TASK, me, ACME));
    expect(await owners()).toEqual([{ orgId: "acme", memberId: ACME.owner }]);

    await ownTask(me);
    await told(new TaskReturnedToPersonalEvent(TASK, "acme"));
    expect(await owners()).toEqual([{ orgId: me.orgId, memberId: me.owner }]);

    await ownTask(ACME);
    await told(new TaskMovedToOrganisationEvent(TASK, me, ACME));
    await told(new OrganisationLeftEvent("acme"));
    expect(await owners()).toEqual([{ orgId: me.orgId, memberId: me.owner }]);
  });

  it("goes on with the next reading after one that failed, and reads again what it missed", async () => {
    await startedSession(FIRST);
    await says({ id: "claude:one" });
    vi.spyOn(costs, "record").mockRejectedValueOnce(new Error("disk full"));
    await replyEnded(FIRST);
    expect(await entries()).toEqual([]);

    await replyEnded(FIRST);

    expect(await counted()).toEqual([["claude:one", FIRST]]);
    expect(
      bed.logger.entries.filter(({ level }) => level === "error"),
    ).toHaveLength(1);
  });

  it("asks a flow for the steps in one go, however many sessions had the conversation", async () => {
    const ids = Array.from(
      { length: 8 },
      (_, index) => `0190a3c2-7b1e-7c00-9000-0000000001${String(index)}0`,
    );
    for (const [index, id] of ids.entries()) {
      await startedSession(id, { startedAt: at(`09:0${String(index)}:00`) });
    }
    await says(
      ...ids.map((id, index) => ({
        id: `claude:${id}`,
        at: at(`09:0${String(index)}:30`),
      })),
    );
    const steps = vi.spyOn(bed.module.get(FlowService), "costStepsOf");
    await replyEnded(ids[0] ?? "");

    expect(await counted()).toEqual(ids.map((id) => [`claude:${id}`, id]));
    expect(steps).toHaveBeenCalledOnce();
  });

  it("reads again shortly after a reply, what its agent wrote meanwhile", async () => {
    await startedSession(FIRST);
    await replyEnded(FIRST);
    await says({ id: "claude:one" });
    await readAgain();

    expect(await counted()).toEqual([["claude:one", FIRST]]);
    expect(await gaps()).toEqual([]);
  });

  it("says a conversation file that is gone after a reply, only once it was read again, and forgets it when the file is back", async () => {
    await startedSession(FIRST);
    hears(FIRST, "Stop");
    await replyEnded(FIRST);
    expect(await gaps()).toEqual([]);

    await readAgain();
    expect(await gaps()).toEqual([
      { session_id: FIRST, reason: "file-gone", missing: "all" },
    ]);

    await says({ id: "claude:one", at: at("11:59:58") });
    await replyEnded(FIRST);
    await readAgain();
    expect(await gaps()).toEqual([]);
    expect(await counted()).toEqual([["claude:one", FIRST]]);
  });

  it("counts a conversation once it came back from the server", async () => {
    await startedSession(FIRST);
    hears(FIRST, "Stop");
    await replyEnded(FIRST);
    await readAgain();
    expect(await gaps()).toHaveLength(1);

    await says({ id: "claude:one", at: at("11:59:58") });
    await told(new ConversationCameBackEvent(TASK, FIRST));
    await readAgain();

    expect(await gaps()).toEqual([]);
    expect(await counted()).toEqual([["claude:one", FIRST]]);
  });

  it("says nothing of a session opened and closed with no prompt", async () => {
    await startedSession(FIRST);
    await startedSession(SECOND, { conversationFile: null });
    hears(FIRST, "SessionEnd");
    await told(new SessionEndedEvent(TASK, FIRST, null));
    await told(new SessionEndedEvent(TASK, SECOND, null));
    await readAgain();

    expect(await gaps()).toEqual([]);
  });

  it("says a session cut before the end of its reply is missing when its file is gone", async () => {
    await startedSession(FIRST);
    hears(FIRST, "UserPromptSubmit");
    hears(FIRST, "PostToolUse");
    await told(new SessionEndedEvent(TASK, FIRST, null));
    await readAgain();

    expect(await gaps()).toEqual([
      { session_id: FIRST, reason: "file-gone", missing: "all" },
    ]);
  });

  it("says nothing of a new conversation that never replied, in a session whose earlier one is counted", async () => {
    await startedSession(FIRST);
    await says({ id: "claude:one", at: at("11:59:58") });
    hears(FIRST, "Stop");
    await replyEnded(FIRST);
    await readAgain();
    await moveCostSession(bed.module, {
      id: FIRST,
      conversationId: OTHER_CONVERSATION,
      at: bed.clock.now(),
    });
    hearsSession(bed.module, {
      id: FIRST,
      conversationId: OTHER_CONVERSATION,
      event: "UserPromptSubmit",
      at: bed.clock.now(),
    });
    await told(new SessionEndedEvent(TASK, FIRST, null));
    await readAgain();

    expect(await gaps()).toEqual([]);
    expect(await counted()).toEqual([["claude:one", FIRST]]);
  });

  it("says a session whose agent never names its conversation file is not counted", async () => {
    await startedSession(FIRST, { agent: "codex", conversationFile: null });
    hears(FIRST, "Stop");
    await replyEnded(FIRST);
    await readAgain();

    expect(await gaps()).toEqual([
      { session_id: FIRST, reason: "agent-reports-nothing", missing: "all" },
    ]);
  });

  it("says nothing of a session whose agent gives no costs", async () => {
    vi.spyOn(bed.module.get(AgentProviderService), "costOf").mockReturnValue(
      null,
    );
    await startedSession(FIRST, { agent: "grok" });
    hears(FIRST, "Stop");
    await replyEnded(FIRST);
    await readAgain();

    expect(await gaps()).toEqual([]);
    expect(await counted()).toEqual([]);
  });

  it("says a reading that failed, until one succeeds", async () => {
    await startedSession(FIRST);
    await says({ id: "claude:one", at: at("11:59:58") });
    hears(FIRST, "Stop");
    vi.spyOn(source, "readings").mockImplementationOnce(() => {
      throw new Error("too many open files");
    });
    vi.spyOn(costs, "record").mockRejectedValueOnce(new Error("disk full"));
    await replyEnded(FIRST);
    await readAgain();
    expect(await gaps()).toEqual([
      { session_id: FIRST, reason: "read-failed", missing: "all" },
    ]);

    await replyEnded(FIRST);
    await readAgain();
    expect(await gaps()).toEqual([]);
    expect(await counted()).toEqual([["claude:one", FIRST]]);
  });

  it("says a reply it could not read beside those it counts, and what a session said in a format it does not know", async () => {
    await startedSession(FIRST);
    await says({ id: "claude:one", at: at("09:01:00") });
    await appendFile(
      file,
      `${JSON.stringify({ type: "assistant", timestamp: at("09:02:00").toISOString(), message: { id: "msg_2" } })}\n`,
    );
    await replyEnded(FIRST);
    await readAgain();

    const other = join(root, `${OTHER_CONVERSATION}.jsonl`);
    await writeFile(other, '{"kind":"answer"}\n');
    await startedSession(SECOND, {
      conversationId: OTHER_CONVERSATION,
      conversationFile: other,
      startedAt: at("10:00:00"),
    });
    hearsSession(bed.module, {
      id: SECOND,
      conversationId: OTHER_CONVERSATION,
      event: "Stop",
      at: NOW,
    });
    await replyEnded(SECOND);
    await readAgain();

    expect(await gaps()).toEqual([
      { session_id: FIRST, reason: "format-unknown", missing: "part" },
      { session_id: SECOND, reason: "format-unknown", missing: "all" },
    ]);
  });

  it("leaves out what was said outside Verdikt in a conversation a session alone resumes", async () => {
    const own = join(root, `${OTHER_CONVERSATION}.jsonl`);
    await startedSession(SECOND, {
      conversationId: OTHER_CONVERSATION,
      conversationFile: own,
      startedAt: at("09:30:00"),
    });
    prompted(SECOND, { conversationId: OTHER_CONVERSATION, time: "09:30:01" });
    await writeFile(
      own,
      claudeReplyLine(replyTokens({ id: "claude:own", at: at("09:31:00") })),
    );
    await replyEnded(SECOND);
    await says({ id: "claude:outside", at: at("11:00:00") });
    await resumes();
    await says({ id: "claude:resumed", at: at("12:10:00") });
    await replyEnded(SECOND);
    await readAgain();

    expect(await counted()).toEqual([
      ["claude:own", SECOND],
      ["claude:resumed", SECOND],
    ]);
    expect(await gaps()).toEqual([]);
  });

  describe("once a session no longer has its conversation", () => {
    beforeEach(async () => {
      await startedSession(FIRST);
      heard("09:01:00", "UserPromptSubmit");
      await says({ id: "claude:first", at: at("09:01:10") });
    });

    it("leaves out what was said outside Verdikt after its program ended, until its next prompt", async () => {
      await replyEnded(FIRST);
      heard("09:05:00", "SessionEnd");
      await told(new SessionEndedEvent(TASK, FIRST, null));
      await says({ id: "claude:outside", at: at("10:00:00") });
      heard("11:00:00", "UserPromptSubmit");
      await says({ id: "claude:again", at: at("11:01:00") });

      expect(await readsAll()).toEqual(["claude:first", "claude:again"]);
      expect(await gaps()).toEqual([]);
    });

    it("leaves out what was said outside Verdikt after it went back to another conversation", async () => {
      const own = join(root, `${OTHER_CONVERSATION}.jsonl`);
      await startedSession(SECOND, {
        conversationId: OTHER_CONVERSATION,
        conversationFile: own,
        startedAt: at("09:30:00"),
      });
      prompted(SECOND, {
        conversationId: OTHER_CONVERSATION,
        time: "09:31:00",
      });
      prompted(SECOND, { conversationId: CONVERSATION, time: "09:59:00" });
      await says({ id: "claude:there", at: at("10:00:00") });
      heard("09:05:00", "SessionEnd");
      prompted(SECOND, {
        conversationId: OTHER_CONVERSATION,
        time: "10:30:00",
      });
      await says({ id: "claude:outside", at: at("11:00:00") });
      await resumes();
      await says({ id: "claude:resumed", at: at("12:09:30") });
      await replyEnded(SECOND);
      await readAgain();

      expect(await counted()).toEqual([
        ["claude:first", FIRST],
        ["claude:there", SECOND],
        ["claude:resumed", SECOND],
      ]);
      expect(await gaps()).toEqual([]);
    });

    it("still counts a last reply written a moment after the end, and what a subagent begun before says later", async () => {
      const subagents = join(root, CONVERSATION, "subagents");
      await mkdir(subagents, { recursive: true });
      heard("09:05:00", "SessionEnd");
      await says({ id: "claude:last", at: at("09:05:02") });
      await writeFile(
        join(subagents, "agent-a1.jsonl"),
        `${JSON.stringify({ type: "user", timestamp: at("09:04:00").toISOString() })}\n${claudeReplyLine(replyTokens({ id: "claude:subagent", at: at("09:12:00") }))}`,
      );

      expect((await readsAll()).toSorted()).toEqual([
        "claude:first",
        "claude:last",
        "claude:subagent",
      ]);
    });

    it("counts on after a crash no event tells, and when the events miss the prompt that came after an end", async () => {
      await says({ id: "claude:crashed", at: at("09:50:00") });
      expect(await readsAll()).toEqual(["claude:first", "claude:crashed"]);

      heard("10:00:00", "SessionEnd");
      await says({ id: "claude:unprompted", at: at("10:30:00") });
      heard("10:31:00", "Stop");

      expect(await readsAll()).toEqual([
        "claude:first",
        "claude:crashed",
        "claude:unprompted",
      ]);
    });

    it("counts on when its events are no longer kept", async () => {
      heard("09:05:00", "SessionEnd");
      await forgetSessionEvents(bed.module);
      await says({ id: "claude:later", at: at("10:00:00") });

      expect(await readsAll()).toEqual(["claude:first", "claude:later"]);
    });
  });

  describe.each([
    { order: "before", startedAt: at("08:00:00") },
    { order: "after", startedAt: at("09:30:00") },
  ])(
    "with a conversation resumed in another task, by a session started $order the one that had it",
    ({ startedAt }) => {
      let elsewhere: string;
      let personal: string;

      beforeEach(async () => {
        elsewhere = join(root, `${OTHER_CONVERSATION}.jsonl`);
        personal = (
          await bed.module.get(PreferenceService).writeIdentity(NOW, null)
        ).orgId;
        await createTask(OTHER_TASK);
        await giveTaskTo(bed.module, { taskId: OTHER_TASK, ...ACME });
        await startedSession(FIRST);
        await startedSession(SECOND, {
          taskId: OTHER_TASK,
          conversationId: OTHER_CONVERSATION,
          conversationFile: elsewhere,
          startedAt,
        });
        prompted(FIRST, { conversationId: CONVERSATION, time: "09:00:01" });
        prompted(SECOND, {
          conversationId: OTHER_CONVERSATION,
          time: "09:30:01",
        });
        await writeFile(
          elsewhere,
          claudeReplyLine(
            replyTokens({ id: "claude:elsewhere", at: at("09:31:00") }),
          ),
        );
        await says({ id: "claude:one", at: at("09:45:00") });
        await replyEndedIn(OTHER_TASK, SECOND);
      });

      const second = {
        sessionId: SECOND,
        taskId: OTHER_TASK,
        orgId: ACME.orgId,
      };

      it("gives each reply to the session that had it then, in its own task", async () => {
        await resumes();
        await says({ id: "claude:two", at: at("12:10:00") });
        await replyEndedIn(OTHER_TASK, SECOND);
        prompted(FIRST, { conversationId: CONVERSATION, time: "12:20:00" });
        await says({ id: "claude:three", at: at("12:21:00") });
        await replyEnded(FIRST);

        const first = { sessionId: FIRST, taskId: TASK, orgId: personal };
        expect(await placed()).toEqual([
          { id: "elsewhere", ...second },
          { id: "one", ...first },
          { id: "two", ...second },
          { id: "three", ...first },
        ]);
        expect(await gaps()).toEqual([]);
      });

      it("opens the gap of a reply it cannot read in the task of the session that had it", async () => {
        await resumes();
        await appendFile(
          file,
          `${JSON.stringify({ type: "assistant", timestamp: at("12:10:00").toISOString(), message: { id: "msg_2" } })}\n`,
        );
        await replyEndedIn(OTHER_TASK, SECOND);
        await readAgain();

        expect(await gapPlaces()).toEqual([
          {
            session_id: SECOND,
            task_id: OTHER_TASK,
            org_id: ACME.orgId,
            member_id: ACME.owner,
            from_at: at("12:10:00"),
            to_at: at("12:10:00"),
          },
        ]);
      });

      it("opens the gap of each session in its own task once the file is gone", async () => {
        await resumes();
        hearsSession(bed.module, {
          id: SECOND,
          conversationId: CONVERSATION,
          event: "Stop",
          at: at("12:10:00"),
        });
        hearsSession(bed.module, {
          id: FIRST,
          conversationId: CONVERSATION,
          event: "Stop",
          at: at("09:45:00"),
        });
        await rm(file);
        await replyEndedIn(OTHER_TASK, SECOND);
        await readAgain();

        expect(await gapPlaces()).toMatchObject([
          { session_id: FIRST, task_id: TASK, org_id: personal },
          { session_id: SECOND, task_id: OTHER_TASK, org_id: ACME.orgId },
        ]);
      });

      it("reads only once nothing runs for the other task that has the conversation", async () => {
        await resumes();
        await says({ id: "claude:two", at: at("12:10:00") });
        const done: string[] = [];
        const written = Promise.withResolvers<void>();
        const record = costs.record.bind(costs);
        vi.spyOn(costs, "record").mockImplementation(async (recording) => {
          done.push("read");
          written.resolve();
          await record(recording);
        });
        void queue.run([OTHER_TASK], async () => {
          await Promise.race([written.promise, setTimeout(LONG_ENOUGH_MS)]);
          done.push("other task");
        });
        await replyEnded(FIRST);

        expect(done).toEqual(["other task", "read"]);
      });
    },
  );
});
