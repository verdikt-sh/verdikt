import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { GetBoardQuery } from "@repo/core/modules/team/queries/get-board/get-board.query";
import type { GetBoardResponseDto } from "@repo/core/modules/team/queries/get-board/get-board.response.dto";
import { GetMemberTaskQuery } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query";
import {
  bootTeam,
  connectTeam,
  TEAM_ME,
  TEAM_ORG,
  type TeamBed,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CARDS = 5000;
const ONCE = "2026-01-01T00:05:00.000Z";
const TWICE = "2026-01-01T00:06:00.000Z";

function board(bed: TeamBed): Promise<GetBoardResponseDto> {
  return bed.queries.execute(new GetBoardQuery());
}

describe("CatalogBoardService, chosen by VERDIKT_FAKE_TEAM", () => {
  let directory: string;
  const beds: TeamBed[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-board-catalog-"));
  });

  afterEach(async () => {
    await Promise.all(beds.splice(0).map((bed) => bed.module.close()));
    await rm(directory, { recursive: true, force: true });
  });

  async function boot(cards: number): Promise<TeamBed> {
    const bed = await bootTeam({
      directory,
      env: { VERDIKT_FAKE_TEAM: String(cards) },
    });
    beds.push(bed);
    await connectTeam(bed);
    return bed;
  }

  it("serves 5,000 cards over 50 members, me first, the same at every boot", async () => {
    const first = await board(await boot(CARDS));
    const again = await board(await boot(CARDS));

    expect(first.cards).toHaveLength(CARDS);
    expect(first.members).toHaveLength(50);
    expect(first.members[0]).toMatchObject({ id: TEAM_ME, you: true });
    expect(first.members.filter(({ you }) => you)).toHaveLength(1);
    expect(new Set(first.cards.map(({ memberId }) => memberId))).toEqual(
      new Set(first.members.map(({ id }) => id)),
    );
    expect(again).toEqual(first);
  });

  it("dates no card after the clock", async () => {
    const bed = await boot(CARDS);
    const now = bed.module.get(ClockService).now().getTime();

    const { cards } = await board(bed);

    expect(cards.filter(({ changedAt }) => changedAt.getTime() > now)).toEqual(
      [],
    );
  });

  it("counts fewer members than 50 when there are fewer cards", async () => {
    const few = await board(await boot(3));

    expect(few.members).toHaveLength(3);
    expect(few.cards).toHaveLength(3);
  });

  it("serves the task of a card and its documents from the same catalog", async () => {
    const bed = await boot(CARDS);
    const [, card] = (await board(bed)).cards;

    const task = await bed.queries.execute(
      new GetMemberTaskQuery({ taskId: card?.taskId ?? "", space: "shown" }),
    );

    expect(task).toMatchObject({
      task: { taskId: card?.taskId, title: card?.title },
      member: { id: card?.memberId },
    });
    expect(task?.documents).toHaveLength(card?.documents ?? -1);
  });

  it("changes what the same card shows at each pass of the engine, dated by the clock", async () => {
    const bed = await boot(CARDS);
    const { next, cards } = await board(bed);
    const clock = vi.spyOn(bed.module.get(ClockService), "now");
    const controller = new AbortController();
    const stream = bed.team.watchBoard(
      { after: next, space: "shown" },
      { signal: controller.signal },
    );

    clock.mockReturnValue(new Date(ONCE));
    await bed.team.passed(TEAM_ORG);
    const once = await stream.next();
    clock.mockReturnValue(new Date(TWICE));
    await bed.team.passed(TEAM_ORG);
    const twice = await stream.next();
    controller.abort();

    if (once.done === true || twice.done === true) {
      throw new Error("the board stream ended before the two passes");
    }
    expect(once.value.cards).toHaveLength(1);
    expect(twice.value.cards.map(({ taskId }) => taskId)).toEqual(
      once.value.cards.map(({ taskId }) => taskId),
    );
    const shown = [cards[0], once.value.cards[0], twice.value.cards[0]].map(
      (card) => card?.documents,
    );
    expect(new Set(shown).size).toBe(shown.length);
    expect(once.value.cards[0]?.changedAt).toBe(ONCE);
    expect(twice.value.cards[0]?.changedAt).toBe(TWICE);
  });
});
