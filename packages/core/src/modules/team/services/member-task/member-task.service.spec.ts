import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import type { MemberTaskView } from "@repo/core/modules/team/domain/board/board.types";
import { GetMemberTaskQuery } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootTeam,
  holdBackgroundCopies,
  connectTeam,
  pullTheirs,
  shelveTheirDocument,
  type TeamBed,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const EDITED = "2026-11-03T09:00:00.000Z";

const PATHS = [
  "design.md",
  "notes.md",
  "plan.md",
  "research.md",
  "review.md",
  "todo.md",
];

const SERVER_DELAY_MS = 10;

function hashOfText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

interface Reads {
  most: () => number;
  count: () => number;
}

function countReads(bed: TeamBed): Reads {
  const original = bed.server.readDocument.bind(bed.server);
  let inFlight = 0;
  let most = 0;
  const spy = vi
    .spyOn(bed.server, "readDocument")
    .mockImplementation(async (id) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      try {
        await new Promise((resolve) => setTimeout(resolve, SERVER_DELAY_MS));
        return await original(id);
      } finally {
        inFlight -= 1;
      }
    });
  return { most: () => most, count: () => spy.mock.calls.length };
}

function failReads(bed: TeamBed): Reads {
  const spy = vi
    .spyOn(bed.server, "readDocument")
    .mockRejectedValue(new Error("the server cannot be read"));
  return { most: () => 1, count: () => spy.mock.calls.length };
}

interface HeldReads {
  release: () => void;
  count: () => number;
}

function holdReads(bed: TeamBed): HeldReads {
  const original = bed.server.readDocument.bind(bed.server);
  const gate = Promise.withResolvers<void>();
  const spy = vi
    .spyOn(bed.server, "readDocument")
    .mockImplementation(async (id) => {
      await gate.promise;
      return original(id);
    });
  return {
    release: () => {
      gate.resolve();
    },
    count: () => spy.mock.calls.length,
  };
}

async function untilTitled(
  stream: AsyncGenerator<MemberTaskView | null>,
  count: number,
): Promise<MemberTaskView | null> {
  for (;;) {
    const step = await stream.next();
    const value = step.done === true ? null : step.value;
    const titled =
      value?.documents.filter(({ title }) => title !== null).length ?? 0;
    if (titled === count || step.done === true) {
      return value;
    }
  }
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, SERVER_DELAY_MS * 5));
}

async function shelveAll(bed: TeamBed): Promise<void> {
  const documents = [];
  for (const [position, path] of PATHS.entries()) {
    documents.push(
      await shelveTheirDocument(bed, {
        index: position + 1,
        path,
        text: `# Heading of ${path}\n\nThe body of ${path}.\n`,
      }),
    );
  }
  await pullTheirs(bed, { tasks: [], documents });
}

describe("MemberTaskService, through TeamService.watchTask", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-watch-member-task-"));
    bed = await bootTeam({ directory });
    holdBackgroundCopies(bed.module);
    await connectTeam(bed);
    await pullTheirs(bed, { tasks: [theirTask(1)] });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("sends the task first, then each change a pull brings, and stops when its signal aborts", async () => {
    const controller = new AbortController();
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );

    const first = await stream.next();
    await pullTheirs(bed, {
      tasks: [],
      documents: [theirDocument(1)],
    });
    const second = await stream.next();
    const read = await bed.queries.execute(
      new GetMemberTaskQuery({ taskId: theirTaskId(1), space: "shown" }),
    );
    const ended = stream.next();
    controller.abort();

    expect(first.value).toMatchObject({ documents: [] });
    expect(second.value).toMatchObject({
      documents: [{ path: "plan.md", updatedAt: EDITED }],
      next: read?.next,
    });
    await expect(ended).resolves.toEqual({ done: true, value: undefined });
  });

  it("reads a task in the space it is asked for, not in the one the app shows", async () => {
    const personal = await bed.queries.execute(
      new GetMemberTaskQuery({
        taskId: theirTaskId(1),
        space: { orgId: null },
      }),
    );
    const team = await bed.queries.execute(
      new GetMemberTaskQuery({
        taskId: theirTaskId(1),
        space: { orgId: CONNECTED_ORGANISATION_ID },
      }),
    );

    expect(personal).toBeNull();
    expect(team).toMatchObject({ task: { taskId: theirTaskId(1) } });
  });

  it("keeps the watch of a task in one space apart from its watch in another", async () => {
    const controller = new AbortController();
    const team = bed.team.watchTask(
      {
        taskId: theirTaskId(1),
        after: 0,
        space: { orgId: CONNECTED_ORGANISATION_ID },
      },
      { signal: controller.signal },
    );
    await team.next();
    const personal = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: { orgId: null } },
      { signal: controller.signal },
    );

    const first = await personal.next();
    controller.abort();

    expect(first.value).toBeNull();
  });

  it("sends null once the task is gone", async () => {
    const controller = new AbortController();
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );
    await stream.next();

    await pullTheirs(bed, {
      tasks: [theirTask(1, { deletedAt: EDITED, updatedAt: EDITED })],
    });

    await expect(stream.next()).resolves.toEqual({ done: false, value: null });
    controller.abort();
  });

  it("loads the documents of an opened task four at a time, then sends them again with their title and excerpt", async () => {
    await shelveAll(bed);
    const reads = countReads(bed);
    const controller = new AbortController();
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );

    const first = await stream.next();
    const second = await stream.next();
    controller.abort();

    expect(first.value).toMatchObject({
      documents: PATHS.map((path) => ({ path, title: null, excerpt: null })),
    });
    expect(second.value).toMatchObject({
      documents: PATHS.map((path) => ({
        path,
        title: `Heading of ${path}`,
        excerpt: `The body of ${path}.`,
      })),
    });
    expect(reads.count()).toBe(PATHS.length);
    expect(reads.most()).toBe(4);
  });

  it("loads nothing for a task nobody opens", async () => {
    const reads = countReads(bed);

    await shelveAll(bed);
    await bed.queries.execute(
      new GetMemberTaskQuery({ taskId: theirTaskId(1), space: "shown" }),
    );
    await new Promise((resolve) => setTimeout(resolve, SERVER_DELAY_MS * 5));

    expect(reads.count()).toBe(0);
  });

  it("keeps sending an opened task whose documents cannot be loaded, without their title", async () => {
    await shelveAll(bed);
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockRejectedValue(new Error("the server cannot be read"));
    const controller = new AbortController();
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );
    await stream.next();
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(PATHS.length);
    });

    await pullTheirs(bed, {
      tasks: [theirTask(1, { title: "Renamed", updatedAt: EDITED })],
    });
    const renamed = await stream.next();
    controller.abort();

    expect(renamed.value).toMatchObject({
      task: { title: "Renamed" },
      documents: PATHS.map((path) => ({ path, title: null })),
    });
  });

  it("reads a loaded document's title from what it learned, without reading its copy on every send, and titles an image by its name unread", async () => {
    await shelveAll(bed);
    await shelveTheirDocument(bed, {
      index: PATHS.length + 1,
      path: "diagram.png",
      text: "not an image",
    });
    await pullTheirs(bed, {
      tasks: [],
      documents: [
        theirDocument(PATHS.length + 1, {
          path: "diagram.png",
          contentHash: hashOfText("not an image"),
          size: "not an image".length,
        }),
      ],
    });
    const reads = countReads(bed);
    const controller = new AbortController();
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );
    const titled = await untilTitled(stream, PATHS.length + 1);
    await settle();
    const copies = bed.module.get<symbol, MemberDocumentCopiesPort>(
      MEMBER_DOCUMENT_COPIES,
    );
    const copyReads = vi.spyOn(copies, "read");

    for (let send = 0; send < 3; send += 1) {
      await bed.queries.execute(
        new GetMemberTaskQuery({ taskId: theirTaskId(1), space: "shown" }),
      );
    }
    await settle();
    controller.abort();

    expect(reads.count()).toBe(PATHS.length);
    expect(copyReads).not.toHaveBeenCalled();
    expect(titled?.documents).toContainEqual(
      expect.objectContaining({
        path: "diagram.png",
        kind: "image",
        title: "diagram.png",
      }),
    );
  });

  it("loads a document that arrives while the task's documents are loading", async () => {
    await shelveAll(bed);
    const { release } = holdReads(bed);
    const controller = new AbortController();
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );
    await stream.next();

    const late = await shelveTheirDocument(bed, {
      index: PATHS.length + 1,
      path: "summary.md",
      text: "# Summary\n\nWhat shipped.\n",
    });
    await pullTheirs(bed, { tasks: [], documents: [late] });
    release();
    const loaded = await untilTitled(stream, PATHS.length + 1);
    controller.abort();

    expect(loaded?.documents).toContainEqual(
      expect.objectContaining({ path: "summary.md", title: "Summary" }),
    );
  });

  it("does not ask again for a document it failed to load, until the server's state changes", async () => {
    await shelveAll(bed);
    const reads = failReads(bed);
    const controller = new AbortController();
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );
    await stream.next();
    await vi.waitFor(() => {
      expect(reads.count()).toBe(PATHS.length);
    });

    await pullTheirs(bed, {
      tasks: [theirTask(1, { title: "Renamed", updatedAt: EDITED })],
    });
    await stream.next();
    await settle();
    const afterPull = reads.count();
    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));
    await vi.waitFor(() => {
      expect(reads.count()).toBe(PATHS.length * 2);
    });
    controller.abort();

    expect(afterPull).toBe(PATHS.length);
  });

  it("stops loading a task's documents once nobody watches it", async () => {
    await shelveAll(bed);
    const reads = holdReads(bed);
    const controller = new AbortController();
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );
    await stream.next();

    const ended = stream.next();
    controller.abort();
    await ended;
    reads.release();
    await settle();

    expect(reads.count()).toBeLessThanOrEqual(4);
  });
});
