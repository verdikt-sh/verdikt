import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
  type MemberDocumentCopyTask,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import type { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import { MemberDocumentUnavailableException } from "@repo/core/modules/team/domain/member-document/member-document.exceptions";
import { DocumentKeepingDomainService } from "@repo/core/modules/team/domain/services/document-keeping/document-keeping.domain-service";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import { MemberDocumentChangesService } from "@repo/core/modules/team/services/member-document-changes/member-document-changes.service";
import {
  type DueMemberDocument,
  DueMemberDocumentsService,
} from "@repo/core/modules/team/services/member-document-copy/due-member-documents.service";
import {
  type HeldMemberDocument,
  HeldMemberDocumentsService,
} from "@repo/core/modules/team/services/member-document-copy/held-member-documents.service";
import { MemberDocumentCopyFilesService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy-files.service";
import { MemberDocumentRoomService } from "@repo/core/modules/team/services/member-document-room/member-document-room.service";
import {
  MEMBER_DOCUMENTS_KIND,
  MemberDocumentRulesService,
} from "@repo/core/modules/team/services/member-document-rules/member-document-rules.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import { MemberMirrorService } from "@repo/core/modules/team/services/member-mirror/member-mirror.service";
import { MemberTaskWarmingService } from "@repo/core/modules/team/services/member-task-warming/member-task-warming.service";

export const BACKGROUND_COPIES_AT_ONCE = 2;

export const TIDIED_EVERY_MS = 60 * 60 * 1000;

interface RulesShown {
  keeping: string;
  pinnedTasks: ReadonlySet<string>;
  pinnedDocuments: ReadonlySet<string>;
}

function changedIn(
  before: ReadonlySet<string>,
  shown: ReadonlySet<string>,
): string[] {
  return [
    ...[...before].filter((id) => !shown.has(id)),
    ...[...shown].filter((id) => !before.has(id)),
  ];
}

function keyOf({ orgId, taskId }: MemberDocumentCopyTask): string {
  return `${orgId}/${taskId}`;
}

function foldedPlaceOf(file: string): string {
  return file.normalize("NFC").toLowerCase();
}

@Injectable()
export class MemberDocumentCopyService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  readonly #passes = new CoalescedRun(() => this.run());
  readonly #tidies = new CoalescedRun(() => this.tidyNow());
  #timer: ReturnType<typeof setInterval> | null = null;
  #hasMoved = false;
  #rulesShown: RulesShown | null = null;
  #swept = false;
  #downloadsHeld = false;
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(MEMBER_DOCUMENT_COPIES)
    private readonly copies: MemberDocumentCopiesPort,
    @Inject(MEMBER_DOCUMENT_COPY_REPOSITORY)
    private readonly copyRows: MemberDocumentCopyRepositoryPort,
    @Inject(MEMBER_TASK_REPOSITORY)
    private readonly memberTasks: MemberTaskRepositoryPort,
    private readonly mirror: MemberMirrorService,
    private readonly files: LockedCopiesFilesService,
    private readonly due: DueMemberDocumentsService,
    private readonly held: HeldMemberDocumentsService,
    private readonly documents: MemberDocumentService,
    private readonly copyFiles: MemberDocumentCopyFilesService,
    private readonly warming: MemberTaskWarmingService,
    private readonly rules: MemberDocumentRulesService,
    private readonly keeping: DocumentKeepingDomainService,
    private readonly changes: MemberDocumentChangesService,
    private readonly room: MemberDocumentRoomService,
    private readonly storage: DeviceStorageService,
    private readonly clock: ClockService,
    board: BoardService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
    board.follow((_taskIds, origin) => {
      if (origin === "server") {
        void this.wake();
      }
    });
  }

  public onApplicationBootstrap(): void {
    this.#timer = setInterval(() => {
      void this.tidy();
    }, TIDIED_EVERY_MS).unref();
  }

  public onModuleDestroy(): void {
    if (this.#timer !== null) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  public wake(): Promise<void> {
    this.#downloadsHeld = false;
    return this.#passes.run();
  }

  public async choicesChanged(): Promise<void> {
    try {
      const before = this.#rulesShown;
      const { byOrganisation, exceptions, pinnedTasks, pinnedDocuments } =
        await this.rules.read(await this.mirror.organisations());
      const keeping = JSON.stringify([[...byOrganisation], exceptions]);
      const shown = { keeping, pinnedTasks, pinnedDocuments };
      this.#rulesShown = shown;
      const moved =
        before?.keeping === keeping
          ? await this.tasksPinnedAnew(before, shown)
          : await this.mirror.liveTaskIds();
      for (const taskId of moved) {
        this.changes.moved(taskId);
      }
    } catch (error) {
      this.logger.warn("the new storage choices could not be shown", {
        err: error,
      });
    }
    await this.wake();
  }

  private async tasksPinnedAnew(
    before: RulesShown,
    shown: RulesShown,
  ): Promise<string[]> {
    const holders = await this.memberTasks.findByDocumentIds(
      changedIn(before.pinnedDocuments, shown.pinnedDocuments),
    );
    return [
      ...changedIn(before.pinnedTasks, shown.pinnedTasks),
      ...holders.map(({ id }) => id),
    ];
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    const kept = (await this.copies.kept()).filter(
      (task) => task.orgId === orgId,
    );
    for (const task of kept) {
      await this.copies.removeTask(task);
    }
    await this.copyRows.removeByOrganisation(orgId);
  }

  public async release(
    documents: readonly HeldMemberDocument[],
    mayLeave: (document: HeldMemberDocument) => Promise<boolean>,
  ): Promise<HeldMemberDocument[]> {
    const released: HeldMemberDocument[] = [];
    for (const document of documents) {
      try {
        if (
          (await mayLeave(document)) &&
          (await this.copyFiles.release(document))
        ) {
          released.push(document);
        }
      } catch (error) {
        this.logger.warn("a member document copy could not be removed", {
          err: error,
          taskId: document.taskId,
        });
      }
    }
    await this.forgetOverwritten(released);
    this.#hasMoved ||= released.length > 0;
    return released;
  }

  public async tidy(): Promise<void> {
    await this.#tidies.run();
    this.show();
  }

  public async run(): Promise<void> {
    await this.#tidies.run();
    await this.download();
    this.show();
  }

  public show(): void {
    this.changes.flush();
    if (this.#hasMoved) {
      this.#hasMoved = false;
      this.storage.remeasure(MEMBER_DOCUMENTS_KIND);
    }
  }

  private async tidyNow(): Promise<void> {
    try {
      await this.removeStale();
      await this.removeDropped();
      await this.removeLeaving();
      if (!this.#swept) {
        this.#swept = await this.removeOrphans();
      }
      await this.mirror.forgetReleased();
    } catch (error) {
      this.logger.warn("the member document copies could not be tidied", {
        err: error,
      });
    }
  }

  private async removeLeaving(): Promise<void> {
    const held = await this.held.findHeld();
    if (held.length === 0) {
      return;
    }
    const rules = await this.rules.read(held.map(({ orgId }) => orgId));
    for (const documents of Map.groupBy(held, keyOf).values()) {
      const leaving = documents.filter((document) =>
        this.isLeaving(document, rules),
      );
      const [first] = leaving;
      if (first === undefined) {
        continue;
      }
      await this.release(leaving, async (document) =>
        this.isLeaving(document, await this.rules.read([document.orgId])),
      );
      if (
        first.archivedAt !== null &&
        leaving.length === documents.length &&
        (await this.copyRows.findByTask(first.taskId)).length === 0
      ) {
        await this.remove(first);
      }
    }
  }

  private isLeaving(
    document: HeldMemberDocument,
    rules: Awaited<ReturnType<MemberDocumentRulesService["read"]>>,
  ): boolean {
    return this.keeping.isLeaving(
      { ...document, now: this.clock.now() },
      this.keeping.keepingOf(document, rules),
    );
  }

  private async download(): Promise<void> {
    if (this.#downloadsHeld) {
      return;
    }
    let due: DueMemberDocument[];
    try {
      await this.room.measured();
      due = await this.dueAhead();
    } catch (error) {
      this.logger.warn("the member documents to copy could not be listed", {
        err: error,
      });
      return;
    }
    const queue = due.values();
    await Promise.all(
      Array.from({ length: BACKGROUND_COPIES_AT_ONCE }, () =>
        this.downloadFrom(queue),
      ),
    );
  }

  private async dueAhead(): Promise<DueMemberDocument[]> {
    const rules = await this.rules.read(await this.mirror.organisations());
    return this.due.findDue({
      taskId: null,
      isWanted: (document) =>
        this.keeping.comesAhead(
          document,
          this.keeping.keepingOf(document, rules),
        ),
    });
  }

  private async downloadFrom(
    queue: Iterator<DueMemberDocument>,
  ): Promise<void> {
    for (let next = queue.next(); next.done !== true; next = queue.next()) {
      await this.warming.settled();
      await this.documents.settled();
      if (this.#downloadsHeld) {
        return;
      }
      try {
        const kept = await this.documents.keep({
          ...next.value,
          isAsked: false,
        });
        if (kept === "write-failed") {
          this.#downloadsHeld = true;
        }
        if (kept === "no-room") {
          this.logger.info(
            "the storage limit is reached, no more member document is copied ahead",
          );
        }
        if (kept === "write-failed" || kept === "no-room") {
          return;
        }
        this.#hasMoved ||= kept === "kept";
      } catch (error) {
        if (error instanceof MemberDocumentUnavailableException) {
          if (!this.#downloadsHeld) {
            this.logger.info(
              "the member document copies wait for the server to be back",
              { err: error },
            );
          }
          this.#downloadsHeld = true;
          return;
        }
        this.logger.warn("a member document could not be copied", {
          err: error,
          documentId: next.value.document.id,
        });
      }
    }
  }

  private async removeStale(): Promise<void> {
    const stale = await this.copyRows.findStale();
    const tasks = new Map<string, MemberDocumentCopyTask>();
    for (const { orgId, taskId } of stale) {
      tasks.set(keyOf({ orgId, taskId }), { orgId, taskId });
    }
    for (const task of tasks.values()) {
      await this.remove(task);
    }
  }

  private async removeDropped(): Promise<void> {
    const dropped = await this.copyRows.findDropped();
    if (dropped.length === 0) {
      return;
    }
    for (const copy of dropped) {
      await this.removeOne(copy);
    }
    await this.forgetOverwritten(dropped);
    const holding = new Set(
      (await this.copyRows.findAll()).map(({ taskId }) => taskId),
    );
    const live = new Set(await this.mirror.liveTaskIds());
    const tasks = new Map(dropped.map((copy) => [keyOf(copy), copy]));
    for (const { orgId, taskId } of tasks.values()) {
      if (!holding.has(taskId) && !live.has(taskId)) {
        await this.remove({ orgId, taskId });
      }
    }
  }

  private async removeOrphans(): Promise<boolean> {
    let removedAll = true;
    const kept = await this.copies.kept();
    const holding = new Set(
      (await this.copyRows.findAll()).map(({ taskId }) => taskId),
    );
    const byOrg = Map.groupBy(kept, ({ orgId }) => orgId);
    for (const [orgId, tasks] of byOrg) {
      const live = new Set(
        (
          await this.memberTasks.findByIds(
            orgId,
            tasks.map(({ taskId }) => taskId),
          )
        )
          .filter(
            ({ id, archivedAt }) => archivedAt === null || holding.has(id),
          )
          .map(({ id }) => id),
      );
      for (const task of tasks) {
        if (!live.has(task.taskId) && !(await this.remove(task))) {
          removedAll = false;
        }
      }
    }
    return removedAll;
  }

  private async remove(task: MemberDocumentCopyTask): Promise<boolean> {
    try {
      await this.copies.removeTask(task);
      await this.copyRows.removeByTask(task.taskId);
      this.changes.moved(task.taskId);
      this.#hasMoved = true;
      return true;
    } catch (error) {
      this.logger.warn("the copies of a member task could not be removed", {
        err: error,
        taskId: task.taskId,
      });
      return false;
    }
  }

  private async forgetOverwritten(
    gone: readonly Pick<
      MemberDocumentCopyAggregate,
      "orgId" | "taskId" | "path"
    >[],
  ): Promise<void> {
    for (const [taskId, copies] of Map.groupBy(gone, (copy) => copy.taskId)) {
      const places = new Set(
        copies.map(({ path }) => foldedPlaceOf(this.files.copyOf(path))),
      );
      for (const other of await this.copyRows.findByTask(taskId)) {
        const file = this.files.copyOf(other.path);
        if (
          places.has(foldedPlaceOf(file)) &&
          (await this.copies.pathOf({ orgId: other.orgId, taskId, file })) ===
            null
        ) {
          await this.copyRows.delete(other);
        }
      }
    }
  }

  private async removeOne(copy: MemberDocumentCopyAggregate): Promise<void> {
    try {
      await this.copyFiles.drop(copy);
      this.#hasMoved = true;
    } catch (error) {
      this.logger.warn("a member document copy could not be removed", {
        err: error,
        taskId: copy.taskId,
      });
    }
  }
}
