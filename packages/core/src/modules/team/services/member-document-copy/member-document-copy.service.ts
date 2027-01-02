import { Inject, Injectable } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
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
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import {
  type DueMemberDocument,
  DueMemberDocumentsService,
} from "@repo/core/modules/team/services/member-document-copy/due-member-documents.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";

export const BACKGROUND_COPY_BYTES = 1024 * 1024;

export const BACKGROUND_COPIES_AT_ONCE = 2;

function keyOf({ orgId, taskId }: MemberDocumentCopyTask): string {
  return `${orgId}/${taskId}`;
}

function placeKeyOf(file: string): string {
  return file.normalize("NFC").toLowerCase();
}

@Injectable()
export class MemberDocumentCopyService {
  readonly #passes = new CoalescedRun(() => this.run());
  #swept = false;
  #downloadsHeld = false;
  readonly #organisationsHeld = new Set<string>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(MEMBER_DOCUMENT_COPIES)
    private readonly copies: MemberDocumentCopiesPort,
    @Inject(MEMBER_DOCUMENT_COPY_REPOSITORY)
    private readonly copyRows: MemberDocumentCopyRepositoryPort,
    @Inject(MEMBER_TASK_REPOSITORY)
    private readonly memberTasks: MemberTaskRepositoryPort,
    private readonly files: LockedCopiesFilesService,
    private readonly due: DueMemberDocumentsService,
    private readonly documents: MemberDocumentService,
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

  public wake(): Promise<void> {
    this.#downloadsHeld = false;
    this.#organisationsHeld.clear();
    return this.#passes.run();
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

  public async run(): Promise<void> {
    try {
      await this.removeStale();
      await this.removeDropped();
      if (!this.#swept) {
        this.#swept = await this.removeOrphans();
      }
    } catch (error) {
      this.logger.warn("the member document copies could not be tidied", {
        err: error,
      });
    }
    await this.download();
  }

  private async download(): Promise<void> {
    if (this.#downloadsHeld) {
      return;
    }
    let due: DueMemberDocument[];
    try {
      due = await this.due.findDue({ maxSize: BACKGROUND_COPY_BYTES });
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

  private async downloadFrom(
    queue: Iterator<DueMemberDocument>,
  ): Promise<void> {
    for (let next = queue.next(); next.done !== true; next = queue.next()) {
      await this.documents.settled();
      if (this.#downloadsHeld) {
        return;
      }
      const { orgId } = next.value;
      if (this.#organisationsHeld.has(orgId)) {
        continue;
      }
      try {
        if ((await this.documents.keep(next.value)) === "write-failed") {
          this.#downloadsHeld = true;
          return;
        }
      } catch (error) {
        if (error instanceof MemberDocumentUnavailableException) {
          if (!this.#organisationsHeld.has(orgId)) {
            this.logger.info(
              "the member document copies wait for the server to be back",
              { err: error, orgId },
            );
          }
          this.#organisationsHeld.add(orgId);
          continue;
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
    for (const copy of await this.copyRows.findDropped()) {
      await this.removeOne(copy);
    }
  }

  private async removeOrphans(): Promise<boolean> {
    let removedAll = true;
    const kept = await this.copies.kept();
    const byOrg = Map.groupBy(kept, ({ orgId }) => orgId);
    for (const [orgId, tasks] of byOrg) {
      const live = new Set(
        (
          await this.memberTasks.findByIds(
            orgId,
            tasks.map(({ taskId }) => taskId),
          )
        )
          .filter(({ archivedAt }) => archivedAt === null)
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
      return true;
    } catch (error) {
      this.logger.warn("the copies of a member task could not be removed", {
        err: error,
        taskId: task.taskId,
      });
      return false;
    }
  }

  private async forgetOverwritten({
    orgId,
    taskId,
    path,
  }: MemberDocumentCopyAggregate): Promise<void> {
    const place = placeKeyOf(this.files.copyOf(path));
    for (const other of await this.copyRows.findByTask(taskId)) {
      const file = this.files.copyOf(other.path);
      if (
        placeKeyOf(file) === place &&
        (await this.copies.pathOf({ orgId, taskId, file })) === null
      ) {
        await this.copyRows.delete(other);
      }
    }
  }

  private async removeOne(copy: MemberDocumentCopyAggregate): Promise<void> {
    try {
      await this.copies.remove({
        orgId: copy.orgId,
        taskId: copy.taskId,
        file: this.files.copyOf(copy.path),
      });
      await this.copyRows.delete(copy);
      await this.forgetOverwritten(copy);
    } catch (error) {
      this.logger.warn("a member document copy could not be removed", {
        err: error,
        taskId: copy.taskId,
      });
    }
  }
}
