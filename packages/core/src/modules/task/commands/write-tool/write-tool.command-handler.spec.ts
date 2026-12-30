import { oneSpace } from "@repo/core/libs/space/space-read";
import { SessionService } from "@repo/core/modules/session/session.service";
import { RetryWorktreeCommand } from "@repo/core/modules/task/commands/retry-worktree/retry-worktree.command";
import {
  WriteToolCommand,
  type WriteToolProps,
} from "@repo/core/modules/task/commands/write-tool/write-tool.command";
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  ToolNameRefusedException,
  ToolNameTakenException,
  ToolNotFoundException,
} from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import { TOOL_GUIDE } from "@repo/core/modules/tool/tool.service";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootOrganisations,
  NORTHWIND_ID,
  type OrganisationBed,
  organisationTables,
  pushedRows,
} from "@repo/core/test-utils/organisation-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import {
  bootTools,
  IN_MEMORY_TOOLS_HOME,
  PERSONAL_TOOLS,
  PROJECT_TOOLS,
  TOOL_BED_ROOT,
  type ToolBed,
} from "@repo/core/test-utils/tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SEARCH = "# Find a client by its name.\nprint('ok')\n";

describe("WriteToolCommand", () => {
  let bed: ToolBed;

  beforeEach(async () => {
    bed = await bootTools();
    bed.toolDisk.put(`${PROJECT_TOOLS}/clients/search.py`, SEARCH);
    bed.toolDisk.put(`${PROJECT_TOOLS}/clients/_api.py`, "URL = ''\n");
    bed.toolDisk.put(`${PROJECT_TOOLS}/notes/today.sh`, "# Today.\n");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function ask(props: Partial<WriteToolProps> = {}) {
    return bed.commands.execute(
      new WriteToolCommand({
        id: TASK_ID,
        repoId: bed.repoId,
        name: "clients/create",
        purpose: "new",
        request: "Create a client\nand give its id",
        session: firstSessionOf(TASK_ID),
        ...props,
      }),
    );
  }

  function firstPrompt() {
    return bed.module.get(SessionService).firstPromptOf(TASK_ID);
  }

  function listed() {
    return bed.queries.execute(new ListTasksQuery());
  }

  it("starts on the repo's own checkout, whose session is asked to write the tool where Verdikt reads it", async () => {
    const task = await ask();

    expect(task.title).toBe("New tool clients/create: Create a client");
    expect(task.worktree).toMatchObject({
      kind: "checkout",
      status: "ready",
      path: TOOL_BED_ROOT,
    });
    expect(bed.git.worktreesOf(TOOL_BED_ROOT)).toEqual([]);
    const prompt = await firstPrompt();
    expect(prompt).toContain(
      [
        "You are writing a new Verdikt tool, clients/create. The user asked:",
        "",
        "> Create a client",
        "> and give its id",
        "",
        `Write it in .verdikt/tools/clients/create, at ${PROJECT_TOOLS}/clients/create, with the extension of its language`,
      ].join("\n"),
    );
    expect(prompt).toContain("The tools of its folder: clients/search.");
    expect(prompt).toContain("The other tools here: notes/today.");
    expect(prompt).toContain("Commit and push nothing");
    expect(prompt).toContain(TOOL_GUIDE);
    expect(prompt).not.toContain("verdikt tool");
  });

  it("changes a tool from its own file", async () => {
    const task = await ask({ name: "clients/search", purpose: "change" });

    expect(task.title).toBe("Change clients/search: Create a client");
    expect(await firstPrompt()).toContain(
      `Its script is .verdikt/tools/clients/search.py, at ${PROJECT_TOOLS}/clients/search.py.`,
    );
  });

  it("writes a personal tool in the home folder it makes, tied to no repository", async () => {
    bed.toolDisk.put(`${PERSONAL_TOOLS}/notes/week.sh`, "# This week.\n");

    const task = await ask({ repoId: null });

    expect(task).toMatchObject({
      repoName: "Personal",
      worktree: {
        kind: "checkout",
        path: `${IN_MEMORY_TOOLS_HOME}/.verdikt`,
      },
    });
    expect([...bed.flowDisk.madeFolders]).toEqual([
      `${IN_MEMORY_TOOLS_HOME}/.verdikt`,
    ]);
    const prompt = await firstPrompt();
    expect(prompt).toContain("Write it in ~/.verdikt/tools/clients/create");
    expect(prompt).toContain("The other tools here: notes/week.");
    expect(prompt).not.toContain("clients/search");
  });

  it("keeps the request as a tool conversation, out of the tasks and of the flow conversations", async () => {
    await ask();

    await expect(listed()).resolves.toMatchObject({
      tasks: [],
      flowConversations: [],
      toolConversations: [
        {
          task: { id: TASK_ID, orgId: null },
          sessionId: firstSessionOf(TASK_ID).id,
          repoId: bed.repoId,
          toolName: "clients/create",
          level: "project",
          path: ".verdikt/tools/clients/create",
          request: "Create a client\nand give its id",
          purpose: "new",
        },
      ],
    });
  });

  it("is archived as a tool conversation, never as a task or a flow conversation", async () => {
    await ask();
    await bed.module.get(TaskService).archive(TASK_ID, { documents: null });

    await expect(
      bed.queries.execute(new ListArchivedQuery({ space: oneSpace(null) })),
    ).resolves.toMatchObject({
      tasks: [],
      flowConversations: [],
      toolConversations: [
        {
          id: TASK_ID,
          repoId: bed.repoId,
          toolName: "clients/create",
          request: "Create a client\nand give its id",
        },
      ],
    });
  });

  it("tries a personal conversation left without a worktree again in the home folder", async () => {
    await ask({ repoId: null });
    const row = await bed.worktreeRows.getById(TASK_ID);
    if (row === null) {
      throw new Error("the checkout was not written down");
    }
    await bed.worktreeRows.delete(row);

    await bed.commands.execute(new RetryWorktreeCommand({ taskId: TASK_ID }));

    expect(await bed.worktreeRows.getById(TASK_ID)).toMatchObject({
      kind: "checkout",
      repoId: null,
      path: `${IN_MEMORY_TOOLS_HOME}/.verdikt`,
    });
  });

  it("records nothing when its task cannot start", async () => {
    vi.spyOn(bed.worktreeRows, "save").mockRejectedValue(new Error("full"));

    await expect(ask()).rejects.toThrow("full");

    await expect(listed()).resolves.toMatchObject({ toolConversations: [] });
  });

  it("starts nothing for a name taken at that place, one a file cannot carry, or a tool that is gone", async () => {
    await expect(ask({ name: "clients/search" })).rejects.toThrow(
      ToolNameTakenException,
    );
    await expect(ask({ name: "Clients/Two words" })).rejects.toThrow(
      ToolNameRefusedException,
    );
    await expect(
      ask({ name: "clients/gone", purpose: "change" }),
    ).rejects.toThrow(ToolNotFoundException);
    expect(await bed.worktreeRows.getById(TASK_ID)).toBeNull();
  });

  it("lets a personal tool take the name of a project's", async () => {
    await expect(
      ask({ repoId: null, name: "clients/search" }),
    ).resolves.toMatchObject({ id: TASK_ID });
  });
});

describe("WriteToolCommand, with an organisation connected", () => {
  let bed: OrganisationBed;

  beforeEach(async () => {
    bed = await bootOrganisations();
  });

  afterEach(async () => {
    await bed.close();
  });

  it("sends nothing of the conversation to the server, while a task beside it is sent", async () => {
    await bed.connect();
    const conversation = documentTaskId(2);

    await bed.commands.execute(
      new WriteToolCommand({
        id: conversation,
        repoId: bed.repoId,
        name: "clients/create",
        purpose: "new",
        request: "Create a client",
        session: firstSessionOf(conversation),
      }),
    );
    await bed.createTask({ index: 1, title: "Fix the login" });

    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "task.save" }),
      ).toContain(documentTaskId(1));
    });
    expect(JSON.stringify(bed.pushed)).not.toContain(conversation);
    await expect(
      organisationTables(bed)
        .tasks.selectFrom("task_outbox")
        .selectAll()
        .where("task_id", "=", conversation)
        .execute(),
    ).resolves.toEqual([]);
  });
});
