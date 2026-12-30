import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { MemberDirectoryChangedEvent } from "@repo/core/modules/server/domain/member-directory/member-directory-changed.event";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import { GetBoardQuery } from "@repo/core/modules/team/queries/get-board/get-board.query";
import type { GetBoardResponseDto } from "@repo/core/modules/team/queries/get-board/get-board.response.dto";
import { GetMemberTaskQuery } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query";
import type { BoardSpace } from "@repo/core/modules/team/services/board/board.service";
import type { BoardChangeView as BoardChange } from "@repo/core/modules/team/team.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootTeam,
  breakMemberTaskReads,
  connectTeam,
  pullTheirs,
  scriptedMember,
  TEAM_ME,
  TEAM_ORG,
  type TeamBed,
  THEIR_OWNER as GRACE,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const EDITED = "2026-11-03T09:00:00.000Z";
const QUIET_MS = 50;
const NEWCOMER = "0190a3c2-7b1e-7c00-8000-0000000000e3";
const ARCHIVED = "2025-12-20T09:00:00.000Z";
const PAST_THE_WINDOW = new Date("2026-02-01T09:00:00.000Z");

interface Reader {
  next: () => Promise<BoardChange>;
  quiet: () => Promise<boolean>;
}

describe("StoredBoardService, through TeamService", () => {
  let directory: string;
  let bed: TeamBed;
  const readers: AbortController[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-board-"));
    bed = await bootTeam({ directory });
  });

  afterEach(async () => {
    for (const reader of readers.splice(0)) {
      reader.abort();
    }
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function connected(): Promise<void> {
    return connectTeam(bed);
  }

  function pull(
    tasks: Record<string, unknown>[],
    documents: Record<string, unknown>[] = [],
  ): Promise<void> {
    return pullTheirs(bed, { tasks, documents });
  }

  function board(): Promise<GetBoardResponseDto> {
    return bed.queries.execute(new GetBoardQuery());
  }

  function read(after: number, space: BoardSpace = "shown"): Reader {
    const controller = new AbortController();
    readers.push(controller);
    const stream = bed.team.watchBoard(
      { after, space },
      { signal: controller.signal },
    );
    let pending: Promise<IteratorResult<BoardChange>> | null = null;
    const take = (): Promise<IteratorResult<BoardChange>> => {
      pending ??= stream.next();
      return pending;
    };
    return {
      next: async () => {
        const result = await take();
        pending = null;
        if (result.done === true) {
          throw new Error("the board stream ended");
        }
        return result.value;
      },
      quiet: async () => {
        const result = await Promise.race([
          take(),
          new Promise<"quiet">((resolve) =>
            setTimeout(() => {
              resolve("quiet");
            }, QUIET_MS),
          ),
        ]);
        return result === "quiet";
      },
    };
  }

  it("shows an empty board and publishes nothing when the app is solo", async () => {
    const solo = await board();
    const reader = read(solo.next);

    bed.team.touched([theirTaskId(1)]);

    expect(solo).toEqual({ members: [], cards: [], next: solo.next });
    await expect(reader.quiet()).resolves.toBe(true);
  });

  it("reads the board of the space it is asked for, the shown one when none is named", async () => {
    await connected();
    await pull([theirTask(1)]);

    const personal = await bed.queries.execute(
      new GetBoardQuery({ space: { orgId: null } }),
    );
    const team = await bed.queries.execute(
      new GetBoardQuery({ space: { orgId: CONNECTED_ORGANISATION_ID } }),
    );

    expect(personal).toEqual({ members: [], cards: [], next: personal.next });
    expect(team.cards).toEqual([
      expect.objectContaining({ taskId: theirTaskId(1) }),
    ]);
    expect((await board()).cards).toEqual(team.cards);
  });

  it("hands the board of the space it is asked for, not of the one the app shows yet", async () => {
    await connected();
    await pull([theirTask(1)]);

    const personal = await read(0, { orgId: null }).next();
    const team = await read(0, { orgId: CONNECTED_ORGANISATION_ID }).next();

    expect(personal).toEqual({
      members: [],
      cards: [],
      removed: [],
      next: expect.any(Number),
    });
    expect(team.cards).toEqual([
      expect.objectContaining({ taskId: theirTaskId(1) }),
    ]);
  });

  it("sends a change to one card as a delta of that card alone", async () => {
    await connected();
    await pull([theirTask(1), theirTask(2)]);
    const reader = read((await board()).next);

    await pull([theirTask(1, { title: "Renamed", updatedAt: EDITED })]);

    const change = await reader.next();
    expect(change).toEqual({
      members: null,
      cards: [
        expect.objectContaining({ taskId: theirTaskId(1), title: "Renamed" }),
      ],
      removed: [],
      next: expect.any(Number),
    });
    await expect(reader.quiet()).resolves.toBe(true);
  });

  it("hands a slow reader each card once, in its last state", async () => {
    await connected();
    await pull([theirTask(1)]);
    const { next } = await board();

    await pull([theirTask(1, { title: "First", updatedAt: EDITED })]);
    await pull([
      theirTask(1, { title: "Second", updatedAt: "2026-11-04T09:00:00.000Z" }),
    ]);
    const reader = read(next);

    const change = await reader.next();
    expect(change.cards).toEqual([
      expect.objectContaining({ taskId: theirTaskId(1), title: "Second" }),
    ]);
    await expect(reader.quiet()).resolves.toBe(true);
  });

  it("names a card whose task is gone as removed", async () => {
    await connected();
    await pull([theirTask(1)]);
    const reader = read((await board()).next);

    await pull([theirTask(1, { deletedAt: EDITED, updatedAt: EDITED })]);

    await expect(reader.next()).resolves.toEqual({
      members: null,
      cards: [],
      removed: [theirTaskId(1)],
      next: expect.any(Number),
    });
  });

  it("splits 1,200 touched cards into messages of 500 at most, and only the last one moves the cursor", async () => {
    await connected();
    const { next } = await board();
    const tasks = Array.from({ length: 1200 }, (_, index) =>
      theirTask(index + 1),
    );
    await pull(tasks);
    const reader = read(next);

    const changes = [
      await reader.next(),
      await reader.next(),
      await reader.next(),
    ];

    expect(changes.map(({ cards }) => cards.length)).toEqual([500, 500, 200]);
    expect(changes.map(({ next: cursor }) => cursor > next)).toEqual([
      false,
      false,
      true,
    ]);
    expect(
      new Set(changes.flatMap(({ cards }) => cards.map(({ taskId }) => taskId)))
        .size,
    ).toBe(1200);
  });

  it("sends the whole board again, members first, when the directory changes", async () => {
    await connected();
    await pull([theirTask(1)]);
    const reader = read((await board()).next);

    await pull([theirTask(1, { title: "Renamed", updatedAt: EDITED })]);
    const card = await reader.next();
    bed.events.publish(new MemberDirectoryChangedEvent(TEAM_ORG));
    const whole = await reader.next();

    expect(card.members).toBeNull();
    expect(whole).toEqual({
      members: [
        { id: TEAM_ME, name: "Alex", you: true },
        { id: GRACE, name: "Grace", you: false },
      ],
      cards: [
        expect.objectContaining({ taskId: theirTaskId(1), title: "Renamed" }),
      ],
      removed: [],
      next: expect.any(Number),
    });
  });

  it("hands the whole board to a cursor an earlier launch handed out, and to one this launch never handed out", async () => {
    await connected();
    await pull([theirTask(1)]);
    const { next } = await board();

    const earlier = await read(1).next();
    const later = await read(next * 2).next();

    for (const whole of [earlier, later]) {
      expect(whole).toEqual({
        members: expect.arrayContaining([
          expect.objectContaining({ id: GRACE }),
        ]),
        cards: [expect.objectContaining({ taskId: theirTaskId(1) })],
        removed: [],
        next,
      });
    }
  });

  it("empties the board once the app is solo again, then hands the whole board when it connects again", async () => {
    await connected();
    await pull([theirTask(1)]);
    const reader = read((await board()).next);

    await bed.server.disconnect(CONNECTED_ORGANISATION_ID);
    const emptied = await reader.next();
    await bed.connect();
    let whole = await reader.next();
    while (whole.cards.length === 0) {
      whole = await reader.next();
    }

    expect(emptied).toEqual({
      members: [],
      cards: [],
      removed: [],
      next: expect.any(Number),
    });
    expect(whole.members).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: GRACE })]),
    );
    expect(whole.cards).toEqual([
      expect.objectContaining({ taskId: theirTaskId(1) }),
    ]);
  });

  it("leaves out the card and the task of a member the directory does not list, until it learns them", async () => {
    await connected();
    const reader = read((await board()).next);

    await pull([theirTask(1, { owner: NEWCOMER })]);
    const hidden = await board();
    const hiddenTask = await bed.queries.execute(
      new GetMemberTaskQuery({ taskId: theirTaskId(1), space: "shown" }),
    );
    await bed.script([
      ...scriptedMember(TEAM_ME, "Alex"),
      ...scriptedMember(GRACE, "Grace"),
      ...scriptedMember(NEWCOMER, "Ada"),
    ]);
    await bed.server.learnMembers({
      orgId: CONNECTED_ORGANISATION_ID,
      owners: new Set([NEWCOMER]),
    });
    let learnt = await reader.next();
    while (learnt.members === null) {
      learnt = await reader.next();
    }

    expect(hidden.cards).toEqual([]);
    expect(hiddenTask).toBeNull();
    expect(learnt.members).toContainEqual({
      id: NEWCOMER,
      name: "Ada",
      you: false,
    });
    expect(learnt.cards).toEqual([
      expect.objectContaining({ taskId: theirTaskId(1), memberId: NEWCOMER }),
    ]);
    await expect(
      bed.queries.execute(
        new GetMemberTaskQuery({ taskId: theirTaskId(1), space: "shown" }),
      ),
    ).resolves.toMatchObject({ member: { id: NEWCOMER, name: "Ada" } });
  });

  it("applies a pulled page and prunes even when a watched member task cannot be read again", async () => {
    await connected();
    await pull([theirTask(1, { archivedAt: ARCHIVED })]);
    const controller = new AbortController();
    readers.push(controller);
    const stream = bed.team.watchTask(
      { taskId: theirTaskId(1), after: 0, space: "shown" },
      { signal: controller.signal },
    );
    await stream.next();
    breakMemberTaskReads(bed.module);

    await pull([
      theirTask(1, {
        title: "Renamed",
        updatedAt: EDITED,
        archivedAt: ARCHIVED,
      }),
    ]);
    vi.spyOn(bed.module.get(ClockService), "now").mockReturnValue(
      PAST_THE_WINDOW,
    );
    const pruned = await bed.team.passed(TEAM_ORG);

    await expect(board()).resolves.toMatchObject({ cards: [] });
    expect(pruned).toEqual(new Set([theirTaskId(1)]));
    await vi.waitFor(() => {
      expect(bed.logger.messages("warn")).toContain(
        "a member task could not be read again",
      );
    });
  });

  it("moves my card when my task, one of its documents or one of its threads is saved", async () => {
    await connected();
    const reader = read((await board()).next);

    await bed.createTask({ index: 1, title: "Fix the login" });
    const created = await reader.next();
    bed.events.publish(new DocumentSavedEvent(documentTaskId(1)));
    const documented = await reader.next();
    await writeCommentThread(bed.commands, {
      threadId: "0193f5a0-7c1e-7e00-8000-000000000002",
      taskId: documentTaskId(1),
      path: "plan.md",
      commentIds: ["0193f5a0-7c1e-7f00-8000-000000000002"],
    });
    const commented = await reader.next();

    for (const change of [created, documented, commented]) {
      expect(change.cards).toEqual([
        expect.objectContaining({
          taskId: documentTaskId(1),
          memberId: TEAM_ME,
        }),
      ]);
    }
  });
});
