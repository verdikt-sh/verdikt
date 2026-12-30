import { AT_THE_TERMINAL } from "@repo/host/command/actor";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import {
  type CommandSpaces,
  SpaceBoundary,
} from "@repo/host/command/space-boundary";
import { describe, expect, it } from "vitest";

const ORG = "org-north";
const OTHER_ORG = "org-south";
const LEFT_ORG = "org-left";

const SPACES: ReadonlyMap<string, string | null> = new Map([
  ["task-mine", null],
  ["task-personal", null],
  ["task-north", ORG],
  ["task-south", OTHER_ORG],
]);

class FakeSpaces implements CommandSpaces {
  public shownOrg: string | null = null;
  public readonly reads: string[] = [];

  public shown(): Promise<string | null> {
    return Promise.resolve(this.shownOrg);
  }

  public spacesOfOrgs(
    orgIds: readonly string[],
  ): Promise<ReadonlyMap<string, string | null>> {
    this.reads.push(`orgs ${orgIds.join(",")}`);
    return Promise.resolve(
      new Map(
        orgIds.map((orgId) => [
          orgId,
          orgId === ORG || orgId === OTHER_ORG ? orgId : null,
        ]),
      ),
    );
  }

  public spacesOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string | null>> {
    this.reads.push(`tasks ${taskIds.join(",")}`);
    return Promise.resolve(
      new Map(
        taskIds.flatMap((taskId) => {
          const space = SPACES.get(taskId);
          return space === undefined ? [] : [[taskId, space] as const];
        }),
      ),
    );
  }

  public tasksOfSessions(
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    this.reads.push(`sessions ${sessionIds.join(",")}`);
    return Promise.resolve(
      new Map(sessionIds.map((id) => [id, id.replace("session-", "task-")])),
    );
  }

  public tasksOfRuns(
    runIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    this.reads.push(`runs ${runIds.join(",")}`);
    return Promise.resolve(
      new Map(runIds.map((id) => [id, id.replace("run-", "task-")])),
    );
  }
}

function agentIn(taskId: string, spaces = new FakeSpaces()): SpaceBoundary {
  return new SpaceBoundary(
    { kind: "session", taskId, sessionId: "session-x" },
    spaces,
  );
}

async function refusalOf(going: Promise<unknown>): Promise<CommandRefusal> {
  const error: unknown = await going.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof CommandRefusal)) {
    throw new Error("the call was let through");
  }
  return error;
}

async function* streamOf<Piece>(...pieces: Piece[]): AsyncGenerator<Piece> {
  for (const piece of pieces) {
    await Promise.resolve();
    yield piece;
  }
}

async function piecesOf(stream: unknown): Promise<unknown[]> {
  const pieces: unknown[] = [];
  if (
    typeof stream !== "object" ||
    stream === null ||
    !(Symbol.asyncIterator in stream)
  ) {
    throw new Error("not a stream");
  }
  for await (const piece of stream as AsyncIterable<unknown>) {
    pieces.push(piece);
  }
  return pieces;
}

describe("the space boundary of an agent", () => {
  it("keeps only the items of its own task's organisation in a list", async () => {
    const boundary = agentIn("task-north");

    await expect(
      boundary.leave(
        {
          tasks: [
            { id: "task-north", orgId: ORG },
            { id: "task-south", orgId: OTHER_ORG },
            { id: "task-personal", orgId: null },
          ],
          flowConversations: [
            { flowName: "ship", task: { id: "task-south", orgId: OTHER_ORG } },
            { flowName: "ship", task: { id: "task-north", orgId: ORG } },
          ],
        },
        { path: "task.list" },
      ),
    ).resolves.toEqual({
      tasks: [{ id: "task-north", orgId: ORG }],
      flowConversations: [
        { flowName: "ship", task: { id: "task-north", orgId: ORG } },
      ],
    });
  });

  it("keeps only Personal items when its own task is Personal, a left organisation counting as Personal", async () => {
    const boundary = agentIn("task-mine");

    await expect(
      boundary.leave(
        [
          { name: "bug", orgId: ORG },
          { name: "chore", orgId: null },
          { name: "old", orgId: LEFT_ORG },
        ],
        { path: "label.list" },
      ),
    ).resolves.toEqual([
      { name: "chore", orgId: null },
      { name: "old", orgId: LEFT_ORG },
    ]);
  });

  it("drops the items that name a task of another space, and keeps those of tasks it does not know", async () => {
    const boundary = agentIn("task-mine");

    await expect(
      boundary.leave(
        {
          runs: [
            { runId: "run-1", taskId: "task-personal" },
            { runId: "run-2", taskId: "task-south" },
            { runId: "run-3", taskId: "task-teammate" },
          ],
        },
        { path: "flow.runs" },
      ),
    ).resolves.toEqual({
      runs: [
        { runId: "run-1", taskId: "task-personal" },
        { runId: "run-3", taskId: "task-teammate" },
      ],
    });
  });

  it("refuses a read whose whole answer belongs to another space", async () => {
    const boundary = agentIn("task-mine");

    await expect(
      refusalOf(
        boundary.leave({ id: "task-south", orgId: ORG }, { path: "task.get" }),
      ),
    ).resolves.toMatchObject({ code: "COMMAND.OTHER_SPACE" });
  });

  it("keeps bytes as they are", async () => {
    const bytes = new Uint8Array([1, 2, 3]);

    await expect(
      agentIn("task-mine").leave({ bytes }, { path: "document.readBytes" }),
    ).resolves.toEqual({ bytes });
  });

  it("refuses a call that names a task, a session or a run of another space", async () => {
    const boundary = agentIn("task-north");

    for (const input of [
      { taskId: "task-south" },
      { taskIds: ["task-north", "task-personal"] },
      { sessionId: "session-south" },
      { runId: "run-personal" },
      { target: { taskId: "task-south" } },
    ]) {
      await expect(
        refusalOf(
          boundary.enter({ path: "x.y", input, asksForAudience: false }),
        ),
      ).resolves.toMatchObject({
        code: "COMMAND.OTHER_SPACE",
        message: expect.stringContaining("its own task"),
      });
    }
  });

  it("lets through a call that names its own space or a task it does not know", async () => {
    const boundary = agentIn("task-north");

    for (const input of [
      undefined,
      { taskId: "task-north" },
      { taskIds: ["task-north", "task-teammate"] },
      { orgId: ORG },
      { space: { kind: "organisation", orgId: ORG } },
    ]) {
      await expect(
        boundary.enter({ path: "x.y", input, asksForAudience: false }),
      ).resolves.toBe(input);
    }
  });

  it("refuses an organisation, or Personal, other than its own", async () => {
    const boundary = agentIn("task-north");

    for (const input of [
      { orgId: OTHER_ORG },
      { orgId: null },
      { space: { kind: "mine" } },
    ]) {
      await expect(
        refusalOf(
          boundary.enter({
            path: "cost.report",
            input,
            asksForAudience: false,
          }),
        ),
      ).resolves.toMatchObject({ code: "COMMAND.OTHER_SPACE" });
    }
  });

  it("lets the person decide when the call asks them for a new organisation, but never moves an agent to Personal", async () => {
    const boundary = agentIn("task-north");

    await expect(
      boundary.enter({
        path: "task.create",
        input: { orgId: OTHER_ORG },
        asksForAudience: true,
      }),
    ).resolves.toEqual({ orgId: OTHER_ORG });
    await expect(
      refusalOf(
        boundary.enter({
          path: "task.create",
          input: { orgId: null },
          asksForAudience: true,
        }),
      ),
    ).resolves.toMatchObject({ code: "COMMAND.OTHER_SPACE" });
  });

  it("reads the team of its own space, whichever the app shows", async () => {
    const spaces = new FakeSpaces();
    spaces.shownOrg = OTHER_ORG;
    const boundary = agentIn("task-north", spaces);

    await expect(
      boundary.enter({
        path: "team.board",
        input: undefined,
        asksForAudience: false,
      }),
    ).resolves.toEqual({ space: { orgId: ORG } });
    await expect(
      boundary.enter({
        path: "team.task",
        input: { taskId: "task-teammate", space: "shown" },
        asksForAudience: false,
      }),
    ).resolves.toEqual({ taskId: "task-teammate", space: { orgId: ORG } });
    await expect(
      refusalOf(
        boundary.enter({
          path: "team.watchBoard",
          input: { after: 0, space: { orgId: OTHER_ORG } },
          asksForAudience: false,
        }),
      ),
    ).resolves.toMatchObject({ code: "COMMAND.OTHER_SPACE" });
  });

  it("reaches the rest of the team only when the app shows its own space", async () => {
    const spaces = new FakeSpaces();
    spaces.shownOrg = OTHER_ORG;
    const input = { taskId: "task-teammate", path: "notes.md" };

    await expect(
      refusalOf(
        agentIn("task-north", spaces).enter({
          path: "team.readDocument",
          input,
          asksForAudience: false,
        }),
      ),
    ).resolves.toMatchObject({ code: "COMMAND.OTHER_SPACE" });
    spaces.shownOrg = ORG;
    await expect(
      agentIn("task-north", spaces).enter({
        path: "team.readDocument",
        input,
        asksForAudience: false,
      }),
    ).resolves.toBe(input);
  });

  it("refuses a secret of a space other than its own, the shown one included when it is another", async () => {
    const spaces = new FakeSpaces();
    spaces.shownOrg = OTHER_ORG;
    const boundary = agentIn("task-north", spaces);

    for (const from of [
      { space: OTHER_ORG },
      { space: null },
      { taskId: null },
    ]) {
      await expect(
        refusalOf(
          boundary.enter({
            path: "flowSecret.list",
            input: { from },
            asksForAudience: false,
          }),
        ),
      ).resolves.toMatchObject({ code: "COMMAND.OTHER_SPACE" });
    }
    await expect(
      boundary.enter({
        path: "flowSecret.list",
        input: { from: { space: ORG } },
        asksForAudience: false,
      }),
    ).resolves.toEqual({ from: { space: ORG } });
    spaces.shownOrg = ORG;
    await expect(
      boundary.enter({
        path: "flowSecret.list",
        input: { from: { taskId: null } },
        asksForAudience: false,
      }),
    ).resolves.toEqual({ from: { taskId: null } });
  });

  it("refuses every call when its own task is gone, rather than take it for Personal", async () => {
    const boundary = agentIn("task-gone");

    await expect(
      refusalOf(
        boundary.enter({
          path: "x.y",
          input: undefined,
          asksForAudience: false,
        }),
      ),
    ).resolves.toMatchObject({ code: "COMMAND.UNKNOWN_SPACE" });
    await expect(
      refusalOf(boundary.leave([{ orgId: null }], { path: "x.y" })),
    ).resolves.toMatchObject({ code: "COMMAND.UNKNOWN_SPACE" });
  });

  it("drops the list items that name no space, unless their procedure is declared", async () => {
    const boundary = agentIn("task-north");

    await expect(
      boundary.leave(
        {
          repos: [{ id: "repo-1" }],
          tasks: [{ orgId: ORG, files: [{ path: "a.md" }] }],
          labels: ["bug"],
        },
        { path: "x.y" },
      ),
    ).resolves.toEqual({
      repos: [],
      tasks: [{ orgId: ORG, files: [{ path: "a.md" }] }],
      labels: ["bug"],
    });
    await expect(
      boundary.leave({ repos: [{ id: "repo-1" }] }, { path: "repo.list" }),
    ).resolves.toEqual({ repos: [{ id: "repo-1" }] });
  });

  it("reads the sessions, the runs and the tasks a call names, each set in one read", async () => {
    const spaces = new FakeSpaces();

    await agentIn("task-north", spaces).enter({
      path: "x.y",
      input: {
        first: { sessionId: "session-north", runId: "run-north" },
        second: { sessionId: "session-teammate", runId: "run-teammate" },
        orgId: ORG,
        other: { orgId: ORG },
      },
      asksForAudience: false,
    });

    expect(spaces.reads.toSorted()).toEqual([
      "orgs org-north",
      "runs run-north,run-teammate",
      "sessions session-north,session-teammate",
      "tasks task-north",
      "tasks task-teammate",
    ]);
  });

  it("drops the pieces of a stream that belong to another space", async () => {
    const pieces = await piecesOf(
      await agentIn("task-north").leave(
        streamOf(
          { taskId: "task-north", running: true },
          { taskId: "task-south", running: true },
          { tasks: [{ orgId: ORG }, { orgId: null }] },
        ),
        { path: "task.watch" },
      ),
    );

    expect(pieces).toEqual([
      { taskId: "task-north", running: true },
      { tasks: [{ orgId: ORG }] },
    ]);
  });
});

describe("the space boundary of a person", () => {
  it("leaves every space open", async () => {
    const boundary = new SpaceBoundary(AT_THE_TERMINAL, new FakeSpaces());
    const list = [
      { orgId: ORG },
      { orgId: OTHER_ORG },
      { taskId: "task-personal" },
    ];

    await expect(
      boundary.enter({
        path: "cost.report",
        input: { space: { kind: "mine" } },
        asksForAudience: false,
      }),
    ).resolves.toEqual({ space: { kind: "mine" } });
    await expect(boundary.leave(list, { path: "x.y" })).resolves.toBe(list);
  });
});
