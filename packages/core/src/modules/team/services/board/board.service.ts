import { Inject, Injectable } from "@nestjs/common";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import type {
  Board,
  BoardChange,
  BoardViewer,
  MemberTaskDetail,
} from "@repo/core/modules/team/domain/board/board.types";
import {
  BOARD_PULSE,
  type BoardPulsePort,
} from "@repo/core/modules/team/services/board/board-pulse.port";
import {
  BOARD,
  type BoardPort,
} from "@repo/core/modules/team/services/board/board.port";

export const BOARD_BATCH = 500;

const VERSIONS_PER_LAUNCH_MS = 1000;

export type BoardSpace = "shown" | { orgId: string | null };

export interface WatchBoardInput {
  after: number;
  space: BoardSpace;
}

export interface WatchBoardOptions {
  signal?: AbortSignal | undefined;
}

export type BoardChangeOrigin = "server" | "this-mac";

export type BoardFollower = (
  taskIds: readonly string[] | null,
  origin: BoardChangeOrigin,
) => void;

interface Catching {
  viewer: BoardViewer | null;
  cursor: number;
  target: number;
}

const WHOLE_BOARD_UNFINISHED = 0;

function batchesOf(ids: readonly string[]): string[][] {
  const batches: string[][] = [];
  for (let start = 0; start < ids.length; start += BOARD_BATCH) {
    batches.push(ids.slice(start, start + BOARD_BATCH));
  }
  return batches.length === 0 ? [[]] : batches;
}

function keyOf(viewer: BoardViewer | null): string | null {
  return viewer === null ? null : `${viewer.orgId}/${viewer.memberId}`;
}

@Injectable()
export class BoardService {
  readonly #journal = new Map<string, number>();
  readonly #followers: BoardFollower[] = [];
  #version: number;
  #wholeSince: number;
  #viewer: { key: string | null } | null = null;
  #wake = Promise.withResolvers<void>();

  public constructor(
    @Inject(BOARD) private readonly source: BoardPort,
    @Inject(BOARD_PULSE) private readonly pulses: BoardPulsePort | null,
    private readonly server: ServerService,
    clock: ClockService,
  ) {
    this.#version = clock.now().getTime() * VERSIONS_PER_LAUNCH_MS;
    this.#wholeSince = this.#version;
  }

  public async board(space: BoardSpace = "shown"): Promise<Board> {
    const next = this.#version;
    const viewer = await this.viewerOf(space);
    if (viewer === null) {
      return { members: [], cards: [], next };
    }
    const [members, cards] = await Promise.all([
      this.source.members(viewer),
      this.source.cards({ viewer, taskIds: null }),
    ]);
    return { members, cards, next };
  }

  public async task(
    taskId: string,
    space: BoardSpace = "shown",
  ): Promise<MemberTaskDetail | null> {
    const viewer = await this.viewerOf(space);
    return viewer === null ? null : this.source.task({ viewer, taskId });
  }

  public follow(follower: BoardFollower): void {
    this.#followers.push(follower);
  }

  public touched(taskIds: Iterable<string>): void {
    this.changed(taskIds, "server");
  }

  public edited(taskIds: Iterable<string>): void {
    this.changed(taskIds, "this-mac");
  }

  public resend(): void {
    this.#journal.clear();
    this.#version += 1;
    this.#wholeSince = this.#version;
    this.wakeUp(null, "server");
  }

  public async checkViewer(): Promise<void> {
    await this.viewer();
  }

  public pulse(): void {
    this.touched(this.pulses?.pulse() ?? []);
  }

  public async *watch(
    { after, space }: WatchBoardInput,
    { signal }: WatchBoardOptions = {},
  ): AsyncGenerator<BoardChange> {
    const left = leftOf(signal);
    let cursor = after;
    for (;;) {
      const woken = this.#wake.promise;
      const viewer = await this.viewerOf(space);
      const target = this.#version;
      const changes =
        cursor < this.#wholeSince || cursor > target
          ? this.wholeBoard(viewer, target)
          : this.catchUp({ viewer, cursor, target });
      for await (const change of changes) {
        if (signal?.aborted === true) {
          return;
        }
        yield change;
      }
      cursor = target;
      await Promise.race([woken, left]);
      if (signal?.aborted === true) {
        return;
      }
    }
  }

  private async *wholeBoard(
    viewer: BoardViewer | null,
    target: number,
  ): AsyncGenerator<BoardChange> {
    if (viewer === null) {
      yield { members: [], cards: [], removed: [], next: target };
      return;
    }
    const [members, cards] = await Promise.all([
      this.source.members(viewer),
      this.source.cards({ viewer, taskIds: null }),
    ]);
    const batches = batchesOf(cards.map(({ taskId }) => taskId));
    const byId = new Map(cards.map((card) => [card.taskId, card]));
    for (const [index, batch] of batches.entries()) {
      yield {
        members: index === 0 ? members : null,
        cards: batch.flatMap((taskId) => byId.get(taskId) ?? []),
        removed: [],
        next: index === batches.length - 1 ? target : WHOLE_BOARD_UNFINISHED,
      };
    }
  }

  private async *catchUp({
    viewer,
    cursor,
    target,
  }: Catching): AsyncGenerator<BoardChange> {
    if (viewer === null || target <= cursor) {
      return;
    }
    const ids = [...this.#journal]
      .filter(([, version]) => version > cursor && version <= target)
      .map(([taskId]) => taskId);
    const batches = batchesOf(ids);
    for (const [index, batch] of batches.entries()) {
      const cards =
        batch.length === 0
          ? []
          : await this.source.cards({ viewer, taskIds: batch });
      const found = new Set(cards.map(({ taskId }) => taskId));
      yield {
        members: null,
        cards,
        removed: batch.filter((taskId) => !found.has(taskId)),
        next: index === batches.length - 1 ? target : cursor,
      };
    }
  }

  public async membership(): ReturnType<ServerService["membership"]> {
    const orgId = await this.server.shownOrganisation();
    return orgId === null ? null : this.server.membership(orgId);
  }

  private viewerOf(space: BoardSpace): Promise<BoardViewer | null> {
    return space === "shown" ? this.viewer() : this.viewerIn(space.orgId);
  }

  private async viewerIn(orgId: string | null): Promise<BoardViewer | null> {
    const membership =
      orgId === null ? null : await this.server.membership(orgId);
    return membership === null
      ? null
      : { orgId: membership.organisationId, memberId: membership.memberId };
  }

  private async viewer(): Promise<BoardViewer | null> {
    const viewer = await this.viewerIn(await this.server.shownOrganisation());
    const key = keyOf(viewer);
    const known = this.#viewer;
    this.#viewer = { key };
    if (known !== null && known.key !== key) {
      this.resend();
    }
    return viewer;
  }

  private changed(taskIds: Iterable<string>, origin: BoardChangeOrigin): void {
    const ids = [...new Set(taskIds)];
    if (ids.length === 0) {
      return;
    }
    for (const taskId of ids) {
      this.#version += 1;
      this.#journal.set(taskId, this.#version);
    }
    this.wakeUp(ids, origin);
  }

  private wakeUp(
    taskIds: readonly string[] | null,
    origin: BoardChangeOrigin,
  ): void {
    const woken = this.#wake;
    this.#wake = Promise.withResolvers<void>();
    woken.resolve();
    for (const follower of this.#followers) {
      follower(taskIds, origin);
    }
  }
}
