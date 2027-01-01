import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemoryBoardCatalogAdapter } from "@repo/core/modules/team/adapters/board-catalog/in-memory-board-catalog.adapter";
import type { BoardViewer } from "@repo/core/modules/team/domain/board/board.types";
import {
  BOARD,
  type BoardPort,
} from "@repo/core/modules/team/services/board/board.port";
import { CatalogBoardService } from "@repo/core/modules/team/services/board/catalog-board.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  bootTeam,
  connectTeam,
  pullTheirs,
  TEAM_ME,
  TEAM_ORG,
  theirDocument,
  theirTask,
} from "@repo/core/test-utils/team-testing";
import { afterEach, describe, expect, it } from "vitest";

const VIEWER: BoardViewer = { orgId: TEAM_ORG, memberId: TEAM_ME };
const NOW = new Date("2026-11-25T09:00:00.000Z");
const UNKNOWN_TASK = "0193f5a0-7c1e-7a00-8000-ffffffffffff";

interface Created {
  board: BoardPort;
  close: () => Promise<void>;
}

async function stored(): Promise<Created> {
  const directory = await mkdtemp(join(tmpdir(), "verdikt-board-contract-"));
  const bed = await bootTeam({ directory });
  await connectTeam(bed);
  await pullTheirs(bed, {
    tasks: [theirTask(1), theirTask(2)],
    documents: [
      theirDocument(1),
      theirDocument(2, { path: "notes.md", updatedAt: NOW.toISOString() }),
    ],
  });
  await bed.createTask({ index: 1, title: "Fix the login" });
  return {
    board: bed.module.get<symbol, BoardPort>(BOARD),
    close: async () => {
      await bed.module.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

function catalog(): Promise<Created> {
  return Promise.resolve({
    board: new CatalogBoardService(
      new InMemoryBoardCatalogAdapter(12, new FakeClockAdapter(NOW)),
    ),
    close: () => Promise.resolve(),
  });
}

const opened: Created[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((created) => created.close()));
});

async function create(created: Promise<Created>): Promise<BoardPort> {
  const done = await created;
  opened.push(done);
  return done.board;
}

describe.each([
  { name: "StoredBoardService", create: stored },
  { name: "CatalogBoardService", create: catalog },
])("$name keeps the board port's contract", ({ create: make }) => {
  it("lists me first, once, under the viewer's id, then the other members", async () => {
    const board = await create(make());

    const members = await board.members(VIEWER);

    expect(members[0]).toMatchObject({ id: TEAM_ME, you: true });
    expect(members.filter(({ you }) => you)).toHaveLength(1);
    expect(members.length).toBeGreaterThan(1);
  });

  it("gives every card to a listed member, mine under the viewer's id", async () => {
    const board = await create(make());

    const [members, cards] = await Promise.all([
      board.members(VIEWER),
      board.cards({ viewer: VIEWER, taskIds: null }),
    ]);

    const listed = new Set(members.map(({ id }) => id));
    expect(cards.length).toBeGreaterThan(1);
    expect(cards.filter(({ memberId }) => !listed.has(memberId))).toEqual([]);
    expect(cards.some(({ memberId }) => memberId === TEAM_ME)).toBe(true);
  });

  it("gives only the cards asked for, and none for an unknown task or an empty ask", async () => {
    const board = await create(make());
    const all = await board.cards({ viewer: VIEWER, taskIds: null });
    const [, second] = all;

    await expect(
      board.cards({
        viewer: VIEWER,
        taskIds: [second?.taskId ?? "", UNKNOWN_TASK],
      }),
    ).resolves.toEqual([second]);
    await expect(board.cards({ viewer: VIEWER, taskIds: [] })).resolves.toEqual(
      [],
    );
  });

  it("serves the task of another member's card with its member, its activity and as many documents as the card counts", async () => {
    const board = await create(make());
    const card = (await board.cards({ viewer: VIEWER, taskIds: null })).find(
      ({ memberId }) => memberId !== TEAM_ME,
    );

    const detail = await board.task({
      viewer: VIEWER,
      taskId: card?.taskId ?? "",
    });

    expect(detail).toMatchObject({
      task: { taskId: card?.taskId, title: card?.title },
      member: { id: card?.memberId },
      activity: card?.activity,
    });
    expect(detail?.documents).toHaveLength(card?.documents.count ?? -1);
    await expect(
      board.task({ viewer: VIEWER, taskId: UNKNOWN_TASK }),
    ).resolves.toBeNull();
  });
});
