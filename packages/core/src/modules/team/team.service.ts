import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { TaskOwner } from "@repo/core/modules/task/task.service";
import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import type {
  BoardChangeView,
  Card,
  CardActivity,
  MemberTaskRead,
  MemberTaskView,
} from "@repo/core/modules/team/domain/board/board.types";
import type { MemberTaskAggregate } from "@repo/core/modules/team/domain/member-task/member-task.aggregate";
import type { StrayMemberDocument } from "@repo/core/modules/team/domain/member-task/member-task.types";
import { BoardViewDomainService } from "@repo/core/modules/team/domain/services/board-view/board-view.domain-service";
import { SyncWindowDomainService } from "@repo/core/modules/team/domain/services/sync-window/sync-window.domain-service";
import {
  MemberTaskMapper,
  type RemoteMemberDocument,
  type RemoteMemberTask,
} from "@repo/core/modules/team/mappers/member-task.mapper";
import {
  type BoardSpace,
  BoardService,
  type WatchBoardInput,
  type WatchBoardOptions,
} from "@repo/core/modules/team/services/board/board.service";
import { MemberDocumentCopyService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy.service";
import {
  MemberTaskService,
  type WatchMemberTaskInput,
  type WatchMemberTaskOptions,
} from "@repo/core/modules/team/services/member-task/member-task.service";

export type {
  BoardChangeView,
  BoardSpace,
  Card,
  CardActivity,
  MemberTaskRead,
  WatchBoardInput,
  WatchBoardOptions,
  WatchMemberTaskInput,
  WatchMemberTaskOptions,
};

const PRUNE_EVERY_MS = 24 * 60 * 60 * 1000;

export interface RemoteMemberRows {
  orgId: string;
  tasks: readonly Readonly<Record<string, unknown>>[];
  documents: readonly Readonly<Record<string, unknown>>[];
}

export interface MemberRowsApplied {
  touched: ReadonlySet<string>;
  dropped: ReadonlySet<string>;
  withdrawn: ReadonlySet<string>;
  replay: boolean;
}

export interface MemberTasksPlaced {
  mirrored: ReadonlySet<string>;
  outside: ReadonlySet<string>;
}

interface Placed {
  kept: Map<string, MemberTaskAggregate>;
  outside: string[];
  gone: string[];
}

interface Landing {
  holder: MemberTaskAggregate;
  remote: RemoteMemberDocument;
  stored: MemberTaskAggregate | null;
}

interface Strays {
  received: StrayMemberDocument[];
  removed: string[];
}

export interface MemberTaskFacts extends TaskOwner {
  title: string;
  repoName: string | null;
}

const NOTHING_APPLIED: MemberRowsApplied = {
  touched: new Set(),
  dropped: new Set(),
  withdrawn: new Set(),
  replay: false,
};

function factsById(
  rows: readonly {
    id: string;
    org_id: string;
    owner: string;
    title: string;
    repo_name: string | null;
  }[],
): Map<string, MemberTaskFacts> {
  return new Map(
    rows.map((row) => [
      row.id,
      {
        orgId: row.org_id,
        owner: row.owner,
        title: row.title,
        repoName: row.repo_name,
      },
    ]),
  );
}

@Injectable()
export class TeamService {
  readonly #mapper = new MemberTaskMapper();
  readonly #pruned = new Map<string, Date>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TEAM_DB) private readonly db: TeamDb,
    @Inject(MEMBER_TASK_REPOSITORY)
    private readonly memberTasks: MemberTaskRepositoryPort,
    private readonly window: SyncWindowDomainService,
    private readonly views: BoardViewDomainService,
    private readonly board: BoardService,
    private readonly memberTaskViews: MemberTaskService,
    private readonly copies: MemberDocumentCopyService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
  }

  public async applyRemote(rows: RemoteMemberRows): Promise<MemberRowsApplied> {
    if (rows.tasks.length === 0 && rows.documents.length === 0) {
      return NOTHING_APPLIED;
    }
    const tasks = this.readAll(rows.tasks, (row) =>
      this.#mapper.taskFromRemote({ orgId: rows.orgId, row }),
    );
    const documents = this.readAll(rows.documents, (row) =>
      this.#mapper.documentFromRemote({ orgId: rows.orgId, row }),
    );
    const named = [
      ...new Set([
        ...tasks.map(({ task }) => task.id),
        ...documents.map(({ document }) => document.taskId),
      ]),
    ];
    const stored = new Map(
      (await this.memberTasks.findByIds(rows.orgId, named)).map((task) => [
        task.id,
        task,
      ]),
    );
    const { outside: wasOutside } = await this.placed(rows.orgId, named);
    const placed = this.place(tasks);
    const touched = new Set(
      [...placed.kept.values()]
        .filter((task) => this.changed(stored.get(task.id) ?? null, task))
        .map((task) => task.id),
    );
    const left = new Set([...placed.outside, ...placed.gone]);
    const strays: Strays = { received: [], removed: [] };
    for (const remote of documents) {
      const { taskId } = remote.document;
      const holder = placed.kept.get(taskId) ?? stored.get(taskId) ?? null;
      if (left.has(taskId) || (holder === null && wasOutside.has(taskId))) {
        this.logger.info(
          "a pulled document's task is out of the sync window, it is skipped",
          { documentId: remote.document.id, taskId },
        );
      } else if (holder === null) {
        this.stray({ remote, strays });
      } else if (
        this.lands({ holder, remote, stored: stored.get(holder.id) ?? null })
      ) {
        placed.kept.set(holder.id, holder);
        touched.add(holder.id);
      }
    }
    await this.memberTasks.applyRemote({
      orgId: rows.orgId,
      tasks: [...placed.kept.values()],
      outside: placed.outside,
      gone: placed.gone,
      strays: strays.received,
      removedStrays: strays.removed,
    });
    return {
      touched,
      dropped: left,
      withdrawn: new Set(placed.gone),
      replay: [...placed.kept.keys()].some((id) => wasOutside.has(id)),
    };
  }

  public async placed(
    orgId: string,
    taskIds: readonly string[],
  ): Promise<MemberTasksPlaced> {
    if (taskIds.length === 0) {
      return { mirrored: new Set(), outside: new Set() };
    }
    const mirrored = await this.db
      .selectFrom("member_task")
      .select("id")
      .where("org_id", "=", orgId)
      .where("id", "in", taskIds)
      .execute();
    const outside = await this.db
      .selectFrom("member_task_outside")
      .select("task_id")
      .where("org_id", "=", orgId)
      .where("task_id", "in", taskIds)
      .execute();
    return {
      mirrored: new Set(mirrored.map(({ id }) => id)),
      outside: new Set(outside.map(({ task_id }) => task_id)),
    };
  }

  public async factsOf(
    taskIds: readonly string[],
  ): Promise<Map<string, MemberTaskFacts>> {
    const rows = await readList(taskIds, (asked) =>
      this.db
        .selectFrom("member_task")
        .select(["id", "org_id", "owner", "title", "repo_name"])
        .where("id", "in", asked)
        .execute(),
    );
    return factsById(rows);
  }

  public async factsIn(orgId: string): Promise<Map<string, MemberTaskFacts>> {
    return factsById(
      await this.db
        .selectFrom("member_task")
        .select(["id", "org_id", "owner", "title", "repo_name"])
        .where("org_id", "=", orgId)
        .execute(),
    );
  }

  public async learnTaskNames({
    orgId,
    rows,
  }: {
    orgId: string;
    rows: RemoteMemberRows["tasks"];
  }): Promise<void> {
    const named = rows.flatMap(({ id, title, repoName, deletedAt }) =>
      typeof id === "string" &&
      typeof title === "string" &&
      typeof deletedAt !== "string"
        ? [
            {
              taskId: id,
              title,
              repoName: typeof repoName === "string" ? repoName : null,
            },
          ]
        : [],
    );
    const gone = rows.flatMap(({ id, deletedAt }) =>
      typeof id === "string" && typeof deletedAt === "string" ? [id] : [],
    );
    if (named.length + gone.length > 0) {
      await this.memberTasks.keepNames({ orgId, named, gone });
    }
  }

  public async taskNamesOf(
    taskIds: readonly string[],
  ): Promise<Map<string, Pick<MemberTaskFacts, "repoName" | "title">>> {
    const rows = await readList(taskIds, (asked) =>
      this.db
        .selectFrom("shared_task_name")
        .select(["task_id", "title", "repo_name"])
        .where("task_id", "in", asked)
        .execute(),
    );
    return new Map(
      rows.map((row) => [
        row.task_id,
        { title: row.title, repoName: row.repo_name },
      ]),
    );
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    await this.copies.leaveOrganisation(orgId);
    await this.memberTasks.leaveOrganisation(orgId);
  }

  public touched(taskIds: Iterable<string>): void {
    this.board.touched(taskIds);
  }

  public async *watchBoard(
    input: WatchBoardInput,
    options: WatchBoardOptions = {},
  ): AsyncGenerator<BoardChangeView> {
    for await (const change of this.board.watch(input, options)) {
      yield this.views.change(change);
    }
  }

  public async *watchTask(
    input: WatchMemberTaskInput,
    options: WatchMemberTaskOptions = {},
  ): AsyncGenerator<MemberTaskView | null> {
    for await (const read of this.memberTaskViews.watch(input, options)) {
      yield this.views.task(read);
    }
  }

  public async titleOf(taskId: string): Promise<string | null> {
    return (await this.memberTasks.getById(taskId))?.title ?? null;
  }

  public async titlesOf(
    orgId: string,
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const tasks = await this.memberTasks.findByIds(orgId, taskIds);
    return new Map(tasks.map(({ id, title }) => [id, title]));
  }

  public async passed(orgId: string): Promise<ReadonlySet<string>> {
    try {
      this.board.pulse();
    } catch (error) {
      this.logger.warn("the fake team could not change its card", {
        err: error,
      });
    }
    const now = this.clock.now();
    const last = this.#pruned.get(orgId) ?? null;
    if (last !== null && now.getTime() - last.getTime() < PRUNE_EVERY_MS) {
      return new Set();
    }
    const outside = (await this.memberTasks.findArchived(orgId))
      .filter(
        (task) =>
          this.window.place(
            { archivedAt: task.archivedAt, deleted: false },
            now,
          ) === "outside",
      )
      .map((task) => task.id);
    await this.memberTasks.applyRemote({
      orgId,
      tasks: [],
      outside,
      gone: [],
      strays: [],
      removedStrays: [],
    });
    this.#pruned.set(orgId, now);
    this.touched(outside);
    return new Set(outside);
  }

  private place(tasks: readonly RemoteMemberTask[]): Placed {
    const now = this.clock.now();
    const latest = new Map(tasks.map((remote) => [remote.task.id, remote]));
    const placed: Placed = { kept: new Map(), outside: [], gone: [] };
    for (const { task, deleted } of latest.values()) {
      const place = this.window.place(
        { archivedAt: task.archivedAt, deleted },
        now,
      );
      if (place === "kept") {
        placed.kept.set(task.id, task);
      } else {
        placed[place].push(task.id);
      }
    }
    return placed;
  }

  private changed(
    stored: MemberTaskAggregate | null,
    pulled: MemberTaskAggregate,
  ): boolean {
    return (
      stored === null ||
      stored.updatedAt.getTime() !== pulled.updatedAt.getTime() ||
      stored.state !== pulled.state
    );
  }

  private lands({ holder, remote, stored }: Landing): boolean {
    const { document, deleted } = remote;
    const held =
      stored?.documents.find((one) => one.id === document.id) ?? null;
    if (deleted) {
      holder.remove(document.id);
      return held !== null;
    }
    holder.receive(document);
    return held?.updatedAt.getTime() !== document.updatedAt.getTime();
  }

  private stray({
    remote,
    strays,
  }: {
    remote: RemoteMemberDocument;
    strays: Strays;
  }): void {
    if (remote.deleted) {
      strays.removed.push(remote.document.id);
    } else {
      strays.received.push(this.#mapper.toStray(remote.document));
    }
  }

  private readAll<Row>(
    rows: readonly Readonly<Record<string, unknown>>[],
    parse: (row: Readonly<Record<string, unknown>>) => Row | null,
  ): Row[] {
    return rows.flatMap((row) => {
      const read = parse(row);
      if (read === null) {
        this.logger.warn(
          "a pulled member row could not be read, it is skipped",
        );
        return [];
      }
      return [read];
    });
  }
}
