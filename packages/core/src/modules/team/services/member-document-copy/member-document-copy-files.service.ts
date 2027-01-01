import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
  type MemberDocumentCopyPlace,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import type { MemberDocumentFacts } from "@repo/core/modules/team/domain/board/board.types";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import { MemberDocumentChangesService } from "@repo/core/modules/team/services/member-document-changes/member-document-changes.service";
import { MemberDocumentRoomService } from "@repo/core/modules/team/services/member-document-room/member-document-room.service";
import type {
  CopyHome,
  CopyWriting,
  HeldCopy,
  MemberDocumentKeepOutcome,
} from "@repo/core/modules/team/services/member-document/member-document.types";
import { MemberMirrorService } from "@repo/core/modules/team/services/member-mirror/member-mirror.service";
import { documentContentHash } from "@repo/server-contract/document-content";

function placeKeyOf({ orgId, taskId, file }: MemberDocumentCopyPlace): string {
  return `${orgId}/${taskId}/${file}`;
}

@Injectable()
export class MemberDocumentCopyFilesService {
  readonly #writes = new KeyedQueue();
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
    private readonly clock: ClockService,
    private readonly room: MemberDocumentRoomService,
    private readonly changes: MemberDocumentChangesService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
  }

  public async isReleased(document: MemberDocumentFacts): Promise<boolean> {
    return (await this.mirror.findReleased([document.id])).has(document.id);
  }

  public async isHeld({
    place,
    path,
    contentHash,
  }: CopyHome): Promise<boolean> {
    const rows = await this.copyRows.findByTask(place.taskId);
    return rows.some(
      (row) => row.path === path && row.contentHash === contentHash,
    );
  }

  public pathOf(home: CopyHome): Promise<string | null> {
    return this.copies.pathOf(home.place);
  }

  public keep(writing: CopyWriting): Promise<MemberDocumentKeepOutcome> {
    return this.#writes.run(placeKeyOf(writing.home.place), () =>
      this.write(writing),
    );
  }

  public release({
    documentId,
    orgId,
    taskId,
    path,
    lastOpenedAt,
    archivedAt,
  }: HeldCopy): Promise<boolean> {
    const place = { orgId, taskId, file: this.files.copyOf(path) };
    return this.#writes.run(placeKeyOf(place), async () => {
      const copy = await this.copyRows.getById(
        MemberDocumentCopyAggregate.idOf({ taskId, path }),
      );
      if (
        copy === null ||
        copy.lastOpenedAt.getTime() !== lastOpenedAt.getTime()
      ) {
        return false;
      }
      await this.copies.remove(place);
      if (archivedAt === null) {
        await this.copyRows.release({ copy, documentId, at: this.clock.now() });
      } else {
        await this.copyRows.delete(copy);
      }
      this.changes.moved(taskId);
      return true;
    });
  }

  public drop(copy: MemberDocumentCopyAggregate): Promise<void> {
    const { orgId, taskId, path } = copy;
    const place = { orgId, taskId, file: this.files.copyOf(path) };
    return this.#writes.run(placeKeyOf(place), async () => {
      await this.copies.remove(place);
      await this.copyRows.delete(copy);
      this.changes.moved(taskId);
    });
  }

  public async opened({ place, path }: CopyHome): Promise<void> {
    const { taskId } = place;
    try {
      const isHeld = await this.#writes.run(placeKeyOf(place), async () => {
        const id = MemberDocumentCopyAggregate.idOf({ taskId, path });
        if ((await this.copyRows.getById(id)) === null) {
          return false;
        }
        await this.copyRows.open({ taskId, path, at: this.clock.now() });
        return true;
      });
      if (isHeld) {
        this.changes.moved(taskId);
      }
    } catch (error) {
      this.logger.warn("the opening of a member document could not be kept", {
        err: error,
        taskId,
      });
    }
  }

  public async homeOf(document: MemberDocumentFacts): Promise<CopyHome | null> {
    return (await this.homesOf([document])).get(document.id) ?? null;
  }

  public async homesOf(
    documents: readonly MemberDocumentFacts[],
  ): Promise<Map<string, CopyHome>> {
    const homes = new Map<string, CopyHome>();
    if (documents.length === 0) {
      return homes;
    }
    const wanted = new Set(documents.map(({ id }) => id));
    const tasks = await this.memberTasks.findByDocumentIds([...wanted]);
    for (const task of tasks) {
      const rows = await this.copyRows.findByTask(task.id);
      const copied = new Map(rows.map((row) => [row.path, row.contentHash]));
      for (const document of task.documents) {
        if (!wanted.has(document.id)) {
          continue;
        }
        homes.set(document.id, {
          place: {
            orgId: task.orgId,
            taskId: task.id,
            file: this.files.copyOf(document.path),
          },
          path: document.path,
          contentHash: document.contentHash,
          keeps: task.archivedAt === null,
          copied: copied.get(document.path) ?? null,
        });
      }
    }
    return homes;
  }

  public async copied(
    document: MemberDocumentFacts,
    home: CopyHome,
  ): Promise<Uint8Array | null> {
    if (home.copied !== document.contentHash) {
      return null;
    }
    const bytes = await this.copies.read(home.place).catch((error: unknown) => {
      this.logger.warn("a member document copy could not be read", {
        err: error,
        documentId: document.id,
      });
      return null;
    });
    if (bytes === null) {
      return null;
    }
    if ((await documentContentHash(bytes)) === document.contentHash) {
      return bytes;
    }
    this.logger.warn("a member document copy no longer matched its hash", {
      documentId: document.id,
    });
    return null;
  }

  private async write(
    writing: CopyWriting,
  ): Promise<MemberDocumentKeepOutcome> {
    const size = writing.bytes.byteLength;
    if (!(await this.room.take(size))) {
      return "no-room";
    }
    const outcome = await this.writeKept(writing);
    if (outcome !== "kept") {
      this.room.giveBack(size);
    }
    return outcome;
  }

  private async writeKept({
    document,
    home,
    bytes,
  }: CopyWriting): Promise<MemberDocumentKeepOutcome> {
    try {
      if (!(await this.isCurrent(document, home))) {
        return "skipped";
      }
      const { orgId, taskId } = home.place;
      const at = this.clock.now();
      const before = await this.copyRows.getById(
        MemberDocumentCopyAggregate.idOf({ taskId, path: home.path }),
      );
      await this.copies.write(home.place, bytes);
      const copy = MemberDocumentCopyAggregate.keep({
        orgId,
        taskId,
        path: home.path,
        contentHash: document.contentHash,
        lastOpenedAt: before?.lastOpenedAt ?? at,
        size: bytes.byteLength,
        at,
      });
      await this.copyRows.save(copy);
      if (await this.isCurrent(document, home)) {
        return "kept";
      }
      await this.copies.remove(home.place);
      await this.copyRows.delete(copy);
      return "skipped";
    } catch (error) {
      this.logger.warn("a member document could not be copied to this device", {
        err: error,
        documentId: document.id,
      });
      return error instanceof ArgumentInvalidException
        ? "skipped"
        : "write-failed";
    }
  }

  private async isCurrent(
    document: MemberDocumentFacts,
    home: CopyHome,
  ): Promise<boolean> {
    const current = await this.homeOf(document);
    return (
      current?.keeps === true &&
      current.path === home.path &&
      current.contentHash === document.contentHash
    );
  }
}
