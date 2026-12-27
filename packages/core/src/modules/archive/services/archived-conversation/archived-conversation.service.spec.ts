import { GetArchivedTaskQuery } from "@repo/core/modules/archive/queries/get-archived-task/get-archived-task.query";
import { ListConversationsHereQuery } from "@repo/core/modules/archive/queries/list-conversations-here/list-conversations-here.query";
import { ListServerConversationsQuery } from "@repo/core/modules/archive/queries/list-server-conversations/list-server-conversations.query";
import { ReadArchivedConversationQuery } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.query";
import {
  type ConversationAvailability,
  ConversationDownloadService,
} from "@repo/core/modules/conversation-download/conversation-download.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import {
  type ArchiveBed,
  bootArchives,
  locateConversation,
} from "@repo/core/test-utils/archive-run-testing";
import { archiveSession } from "@repo/core/test-utils/archive-testing";
import { scriptTaskId } from "@repo/core/test-utils/script-testing";
import { firstSessionIdOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const SESSION = firstSessionIdOf(TASK);
const FILE = "/home/fake/.claude/projects/-work/conversation.jsonl";
const DOWNLOADED = `/downloads/${SESSION}/copy.jsonl`;

function saying(text: string): string {
  return `${JSON.stringify({ type: "assistant", message: { content: text } })}\n`;
}

describe("the conversation of an archived session", () => {
  let bed: ArchiveBed;
  let store: Awaited<ReturnType<typeof locateConversation>>;
  let downloads: ConversationDownloadService;

  beforeEach(async () => {
    bed = await bootArchives({ teardownMs: 200 });
    await bed.createTask({ index: 1, title: "Fix the login" });
    downloads = bed.module.get(ConversationDownloadService);
    store = await locateConversation(bed, { sessionId: SESSION, file: FILE });
    await bed.archive(1);
    await bed.settled(1);
    store.remove(FILE);
    store.forget(SESSION);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function wasDownloaded(text: string): void {
    store.write(DOWNLOADED, saying(text));
    vi.spyOn(downloads, "fileOf").mockResolvedValue(DOWNLOADED);
    vi.spyOn(downloads, "downloadedAmong").mockImplementation((ids) =>
      Promise.resolve(new Set(ids)),
    );
  }

  function serverSays(answer: ConversationAvailability): void {
    vi.spyOn(downloads, "availabilityOf").mockResolvedValue(
      new Map([[SESSION, answer]]),
    );
  }

  function inAnOrganisation(): void {
    vi.spyOn(bed.module.get(SyncService), "isAttached").mockResolvedValue(true);
  }

  function read() {
    return bed.queries.execute(
      new ReadArchivedConversationQuery({ sessionId: SESSION }),
    );
  }

  function onServer() {
    return bed.queries.execute(
      new ListServerConversationsQuery({ taskId: TASK }),
    );
  }

  async function opens(): Promise<boolean | undefined> {
    const task = await bed.queries.execute(
      new GetArchivedTaskQuery({ taskId: TASK }),
    );
    return task?.sessions[0]?.hasConversation;
  }

  function here() {
    return bed.queries.execute(new ListConversationsHereQuery());
  }

  it("tells which archived sessions have a conversation here, its own or a downloaded one, without the server", async () => {
    await archiveSession(bed.module, { sessionId: SESSION, at: new Date() });
    const asked = vi.spyOn(downloads, "availabilityOf");

    await expect(here()).resolves.toEqual({
      sessions: [],
      conversationTasks: [],
    });

    store.write(FILE, saying("From here."));
    await expect(here()).resolves.toMatchObject({ sessions: [SESSION] });

    store.remove(FILE);
    wasDownloaded("From the server.");
    await expect(here()).resolves.toMatchObject({ sessions: [SESSION] });
    expect(asked).not.toHaveBeenCalled();
  });

  it("tells it of the flow and tool conversations too, by their task, in one look at the files", async () => {
    const other = scriptTaskId(2);
    await bed.createTask({ index: 2, title: "Tidy the readme" });
    const onTool = scriptTaskId(3);
    const toolFile = FILE.replace("conversation", "tool");
    await bed.createTask({ index: 3, title: "Add a limit" });
    await locateConversation(bed, {
      sessionId: firstSessionIdOf(onTool),
      file: toolFile,
    });
    await bed.archive(3);
    await bed.settled(3);
    vi.spyOn(bed.module.get(FlowService), "conversations").mockResolvedValue({
      taskIds: new Set([TASK, other, onTool]),
      flows: [TASK, other].map((taskId) => ({
        taskId,
        sessionId: firstSessionIdOf(taskId),
        flowId: "flow",
        flowName: "tidy",
        request: "Tidy",
        level: "personal",
        path: "",
        purpose: "change",
        written: true,
        startedAt: new Date(),
      })),
      tools: [
        {
          taskId: onTool,
          sessionId: firstSessionIdOf(onTool),
          repoId: null,
          toolName: "clients/add",
          request: "Add a limit",
          level: "personal",
          path: "",
          purpose: "change",
          startedAt: new Date(),
        },
      ],
    });
    store.write(FILE, saying("From here."));
    store.write(toolFile, saying("From here too."));
    const looked = vi.spyOn(store, "held");

    await expect(here()).resolves.toMatchObject({
      conversationTasks: [TASK, onTool],
    });
    expect(looked).toHaveBeenCalledTimes(1);
  });

  it("reads the one of this computer before a downloaded one", async () => {
    wasDownloaded("From the server.");
    store.write(FILE, saying("From here."));

    await expect(read()).resolves.toEqual({
      messages: [{ from: "assistant", text: "From here." }],
      whole: true,
    });
  });

  it("reads a downloaded one, and leaves out the marker that ends a step", async () => {
    wasDownloaded("Built.\n\n<verdikt-step-done/>");

    await expect(read()).resolves.toEqual({
      messages: [{ from: "assistant", text: "Built." }],
      whole: true,
    });
    await expect(opens()).resolves.toBe(true);
  });

  it("asks the server for nothing when the task or a conversation is read", async () => {
    const listed = vi.spyOn(downloads, "availabilityOf");
    const downloaded = vi.spyOn(downloads, "download");

    await expect(opens()).resolves.toBe(false);
    await expect(read()).resolves.toBeNull();

    expect(listed).not.toHaveBeenCalled();
    expect(downloaded).not.toHaveBeenCalled();
  });

  it("says what the server has, without downloading it", async () => {
    inAnOrganisation();
    serverSays({ kind: "available", bytes: 12, updatedAt: new Date() });
    const downloaded = vi.spyOn(downloads, "download");

    await expect(onServer()).resolves.toEqual({
      orgId: expect.any(String),
      conversations: [{ sessionId: SESSION, state: "available" }],
    });
    expect(downloaded).not.toHaveBeenCalled();
  });
});
