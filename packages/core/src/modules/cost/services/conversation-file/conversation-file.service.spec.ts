import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import { CostCatchUpService } from "@repo/core/modules/cost/services/cost-catch-up/cost-catch-up.service";
import { ownConversationsIn } from "@repo/core/test-utils/agent-account-testing";
import {
  codexInstructionLine,
  codexLine,
  codexMetaLine,
  codexRecordLine,
  codexRolloutIn,
  codexTokenSource,
  readsCodexFrom,
  writeRollout,
} from "@repo/core/test-utils/codex-rollout-testing";
import {
  readsClaudeFrom,
  startCostSession,
  hearsSession,
  sessionEventsWritten,
} from "@repo/core/test-utils/cost-testing";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2026-12-24T12:00:00.000Z");
const START = new Date("2026-12-24T09:00:00.000Z");
const TASK = "0190a3c2-7b1e-7c00-a000-000000000001";
const FIRST = "0190a3c2-7b1e-7c00-9000-000000000001";
const SECOND = "0190a3c2-7b1e-7c00-9000-000000000002";

function record(id: string, thread: string): string {
  return codexRecordLine(id, { thread_id: `thread-${thread}` });
}

describe("ConversationFileService", () => {
  let bed: FlowBed;
  let home: string;
  let codex: ReturnType<typeof codexTokenSource>;
  let catchUp: CostCatchUpService;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "verdikt-conversation-file-"));
    codex = codexTokenSource();
    bed = await bootFlows({
      imports: [CoreCostModule],
      overrides: [
        readsClaudeFrom(),
        readsCodexFrom(codex),
        ownConversationsIn({ codex: join(home, "sessions") }),
      ],
    });
    bed.clock.set(NOW);
    catchUp = bed.module.get(CostCatchUpService);
    await catchUp.run();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(home, { recursive: true, force: true });
  });

  async function codexSession(id: string): Promise<string> {
    const conversationId = `${id.slice(0, -1)}9`.replace(
      "-9000-",
      `-800${id.slice(-1)}-`,
    );
    await startCostSession(bed.module, {
      id,
      taskId: TASK,
      conversationId,
      conversationFile: null,
      startedAt: START,
      agent: "codex",
      stepIndex: 0,
    });
    return conversationId;
  }

  async function repliedUnfound(id: string): Promise<void> {
    const conversationId = await codexSession(id);
    hearsSession(bed.module, {
      id,
      conversationId,
      event: "Stop",
      at: START,
    });
    await sessionEventsWritten(bed.module, 1);
  }

  async function wrote(id: string, ...lines: string[]): Promise<string> {
    const file = codexRolloutIn(home, { thread: `thread-${id}` });
    await writeRollout(file, [
      codexMetaLine({ id: `thread-${id}`, session_id: `thread-${id}` }),
      codexInstructionLine(id),
      ...lines,
    ]);
    return file;
  }

  function db(): CostDb {
    return bed.module.get<symbol, CostDb>(COST_DB);
  }

  function counted() {
    return db()
      .selectFrom("cost_entry")
      .select(["id", "session_id"])
      .orderBy("id")
      .execute();
  }

  function gaps() {
    return db()
      .selectFrom("cost_gap")
      .select(["session_id", "reason"])
      .orderBy("session_id")
      .execute();
  }

  it("counts two Codex sessions started at the same moment, each in its own", async () => {
    await codexSession(FIRST);
    await codexSession(SECOND);
    await wrote(FIRST, record("resp_1", FIRST));
    await wrote(SECOND, record("resp_2", SECOND));

    await catchUp.run();

    expect(await counted()).toEqual([
      { id: "codex:resp_1", session_id: FIRST },
      { id: "codex:resp_2", session_id: SECOND },
    ]);
    expect(await gaps()).toEqual([]);
  });

  it("looks for a file once, and misses nothing when Codex deletes one already read", async () => {
    await codexSession(FIRST);
    const file = await wrote(FIRST, record("resp_1", FIRST));
    await catchUp.run();
    await rm(file);
    const looked = vi.spyOn(codex, "conversationFilesOf");
    const read = vi.spyOn(codex, "readings");

    await catchUp.run();

    expect(read).not.toHaveBeenCalled();
    expect(looked).not.toHaveBeenCalled();
    expect(await gaps()).toEqual([]);
    expect(await counted()).toHaveLength(1);
  });

  it("says a session whose file it cannot find is not counted, until it finds it", async () => {
    await repliedUnfound(FIRST);
    await catchUp.run();
    expect(await gaps()).toEqual([
      { session_id: FIRST, reason: "agent-reports-nothing" },
    ]);

    await wrote(FIRST, record("resp_1", FIRST));
    await catchUp.run();
    expect(await gaps()).toEqual([]);
    expect(await counted()).toHaveLength(1);
  });

  it("says a session whose files cannot be searched is not counted", async () => {
    await repliedUnfound(FIRST);
    vi.spyOn(codex, "conversationFilesOf").mockRejectedValue(
      new Error("not allowed"),
    );

    await catchUp.run();

    expect(await gaps()).toEqual([
      { session_id: FIRST, reason: "agent-reports-nothing" },
    ]);
  });

  it("says a Codex that wrote answers and no count", async () => {
    await codexSession(FIRST);
    await wrote(
      FIRST,
      codexLine("response_item", { type: "message", role: "assistant" }),
    );

    await catchUp.run();

    expect(await gaps()).toEqual([
      { session_id: FIRST, reason: "format-unknown" },
    ]);
  });
});
