import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { sameDocumentSettings } from "@repo/core/libs/document-kind/document-kind";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DocumentService,
  type TaskFolderSignalHandler,
} from "@repo/core/modules/document/document.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import { DocumentHeldBackEvent } from "@repo/core/modules/shareable-document/domain/document/document-held-back.event";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import { DocumentAggregate } from "@repo/core/modules/shareable-document/domain/document/document.aggregate";
import type {
  DocumentRefusal,
  DocumentUploadScope,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import {
  type DocumentFileStamp,
  DocumentFilesService,
  type RefusedFile,
} from "@repo/core/modules/shareable-document/services/document-files/document-files.service";
import { DocumentOutboxService } from "@repo/core/modules/shareable-document/services/document-outbox/document-outbox.service";
import { DocumentOwnerService } from "@repo/core/modules/shareable-document/services/document-owner/document-owner.service";
import { DocumentSettingsService } from "@repo/core/modules/shareable-document/services/document-settings/document-settings.service";
import {
  DocumentSourceService,
  type DocumentSourceFile,
} from "@repo/core/modules/shareable-document/services/document-source/document-source.service";
import { DocumentTooLargeService } from "@repo/core/modules/shareable-document/services/document-too-large/document-too-large.service";
import { ShareableContentService } from "@repo/core/modules/shareable-document/services/shareable-content/shareable-content.service";
import {
  type ShareableTask,
  TaskService,
} from "@repo/core/modules/task/task.service";
import {
  type DocumentSettings,
  documentKindOf,
  sharingOf,
} from "@repo/server-contract/document-path";

const INVENTORY_BATCH = 20;

interface TaskScan {
  task: ShareableTask;
  settings: DocumentSettings;
  identity: WriteIdentity;
  at: Date;
}

interface FileScan {
  file: DocumentSourceFile;
  known: DocumentFileStamp | null;
  document: DocumentAggregate | null;
  scan: TaskScan;
}

interface FileOutcome {
  stamp: DocumentFileStamp;
  write: DocumentAggregate | null;
}

@Injectable()
export class DocumentScanService
  implements TaskFolderSignalHandler, OnModuleInit
{
  private readonly logger: LoggerPort;
  private readonly following = new Set<string>();
  private readonly scanning = new Map<string, Promise<void>>();

  public constructor(
    private readonly source: DocumentSourceService,
    @Inject(DOCUMENT_REPOSITORY)
    private readonly documents: DocumentRepositoryPort,
    private readonly files: DocumentFilesService,
    private readonly outbox: DocumentOutboxService,
    private readonly tasks: TaskService,
    private readonly owners: DocumentOwnerService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly signals: DocumentService,
    private readonly shareable: ShareableContentService,
    private readonly settings: DocumentSettingsService,
    private readonly tooLarge: DocumentTooLargeService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "document" });
  }

  public onModuleInit(): void {
    this.signals.onTaskFolderSignal(this);
  }

  public async rescan(taskId: string): Promise<void> {
    try {
      await this.scan(taskId);
    } catch (error) {
      this.logger.error("the documents of a task could not be scanned", {
        err: error,
      });
    }
  }

  public turnOff(): Promise<void> {
    return Promise.resolve();
  }

  public async scan(taskId: string): Promise<void> {
    const owner = await this.tasks.ownerOf(taskId);
    if (
      owner === null ||
      !(await this.outbox.targets(owner.orgId)) ||
      (await this.tasks.isPickedUp(taskId))
    ) {
      return;
    }
    const archived = await this.tasks.isArchived(taskId);
    await this.scanTask({ taskId, archived }, null);
  }

  public async inventory(scope: DocumentUploadScope): Promise<number> {
    const shareable = await this.tasks.shareable();
    for (let start = 0; start < shareable.length; start += INVENTORY_BATCH) {
      const batch = shareable.slice(start, start + INVENTORY_BATCH);
      await Promise.all(batch.map((task) => this.scanTask(task, scope.orgId)));
    }
    for (const { taskId, path } of await this.outbox.tooLarge(scope)) {
      await this.files.refuse(taskId, path);
    }
    return this.outbox.uploadCount(scope);
  }

  public async recheck(ids: readonly string[]): Promise<void> {
    const found = await this.documents.findByIds(ids);
    const taskIds = new Set(found.map((document) => document.taskId));
    for (const taskId of taskIds) {
      await this.scan(taskId);
    }
  }

  public async follow(
    orgId: string,
    settings: DocumentSettings,
  ): Promise<void> {
    const previous = this.settings.followed(orgId);
    const changed = this.settings.follow(orgId, settings);
    if (!changed && previous !== null) {
      return;
    }
    const refused = await this.files.refused();
    if (refused.length === 0) {
      return;
    }
    const ofOrg = new Set(
      (await this.tasks.owners())
        .filter((task) => task.orgId === orgId)
        .map(({ taskId }) => taskId),
    );
    const owned = refused.filter(({ taskId }) => ofOrg.has(taskId));
    const before = this.tooLarge.marksOf(owned, previous);
    if (changed) {
      await this.rescanRefused(orgId, owned);
    }
    const left = (await this.files.refused()).filter(({ taskId }) =>
      ofOrg.has(taskId),
    );
    const after = this.tooLarge.marksOf(left, settings);
    this.tellHeldBack(orgId, { before, after });
  }

  public async followMove(taskId: string): Promise<void> {
    await this.files.forgetRefused([taskId]);
    await this.rescan(taskId);
  }

  public async refuse({
    taskId,
    path,
    notShared,
  }: DocumentRefusal): Promise<void> {
    if (notShared === "size") {
      await this.tooLarge.refuse({ taskId, path });
      return;
    }
    await this.files.refuse(taskId, path);
  }

  public async forget(ids: readonly string[]): Promise<void> {
    const found = await this.documents.findByIds(ids);
    for (const taskId of new Set(found.map((document) => document.taskId))) {
      await this.files.forget(
        taskId,
        found
          .filter((document) => document.taskId === taskId)
          .map(({ path }) => path),
      );
    }
  }

  private async rescanRefused(
    orgId: string,
    refused: readonly RefusedFile[],
  ): Promise<void> {
    const taskIds = [...new Set(refused.map(({ taskId }) => taskId))];
    this.following.add(orgId);
    try {
      await this.files.forgetRefused(taskIds);
      for (const taskId of taskIds) {
        await this.rescan(taskId);
      }
    } finally {
      this.following.delete(orgId);
    }
  }

  private tellHeldBack(
    orgId: string,
    { before, after }: Record<"before" | "after", ReadonlySet<string>>,
  ): void {
    if (!this.following.has(orgId) && !isDeepStrictEqual(before, after)) {
      this.events.publish(new DocumentHeldBackEvent(orgId));
    }
  }

  private tellScanned(
    { taskId, orgId }: { taskId: string; orgId: string | null },
    found: Record<"before" | "after", Iterable<DocumentFileStamp>>,
  ): void {
    if (orgId === null) {
      return;
    }
    const settings = this.settings.followed(orgId);
    const marksOf = (stamps: Iterable<DocumentFileStamp>) =>
      this.tooLarge.marksOf(
        [...stamps]
          .filter(({ state }) => state === "refused")
          .map(({ path, stamp }) => ({ taskId, path, stamp })),
        settings,
      );
    this.tellHeldBack(orgId, {
      before: marksOf(found.before),
      after: marksOf(found.after),
    });
  }

  private scanTask(
    task: ShareableTask,
    uploading: string | null,
  ): Promise<void> {
    const { taskId } = task;
    const previous = this.scanning.get(taskId) ?? Promise.resolve();
    const scanned = previous.then(() => this.scanTaskAlone(task, uploading));
    const settled = scanned.catch(() => undefined);
    this.scanning.set(taskId, settled);
    void settled.then(() => {
      if (this.scanning.get(taskId) === settled) {
        this.scanning.delete(taskId);
      }
    });
    return scanned;
  }

  private async scanTaskAlone(
    task: ShareableTask,
    uploading: string | null,
  ): Promise<void> {
    const files = await this.source.files(task);
    if (files === null) {
      return;
    }
    const at = this.clock.now();
    const identity = await this.owners.of(task.taskId);
    const settings = this.settings.of(identity.orgId);
    const scan = { task, settings, identity, at };
    const [stamps, documents] = await Promise.all([
      this.files.stampsOf(task.taskId),
      this.documents.findByTask(task.taskId),
    ]);
    const byPath = new Map(
      documents.map((document) => [document.path, document]),
    );
    const outcomes: FileOutcome[] = [];
    for (const file of files) {
      const known = stamps.get(file.path) ?? null;
      if (known?.stamp === file.stamp) {
        continue;
      }
      const outcome = await this.scanFile({
        file,
        known,
        document: byPath.get(file.path) ?? null,
        scan,
      });
      if (outcome !== null) {
        outcomes.push(outcome);
      }
    }
    const kept = new Set(files.map((file) => file.path));
    const gone = documents.filter(
      (document) => !document.deleted && !kept.has(document.path),
    );
    for (const document of gone) {
      document.remove({ identity, at });
    }
    const writes = [
      ...outcomes.flatMap(({ write }) => (write === null ? [] : [write])),
      ...gone,
    ];
    const owner = await this.owners.save({
      taskId: task.taskId,
      documents: writes,
      uploading,
    });
    await this.files.stamp(
      task.taskId,
      outcomes.map(({ stamp }) => stamp),
    );
    await this.files.forget(
      task.taskId,
      [...stamps.keys()].filter((path) => !kept.has(path)),
    );
    const known = new Map([
      ...[...stamps].filter(([path]) => kept.has(path)),
      ...outcomes.map(({ stamp }) => [stamp.path, stamp] as const),
    ]);
    this.tellScanned(
      { taskId: task.taskId, orgId: owner.orgId },
      { before: stamps.values(), after: known.values() },
    );
    if (writes.length > 0) {
      this.events.publish(new DocumentSavedEvent(task.taskId));
    }
    const followed = this.settings.of(owner.orgId);
    if (!sameDocumentSettings(followed, settings)) {
      await this.files.forgetRefused([task.taskId]);
      await this.scanTaskAlone(task, uploading);
    }
  }

  private async scanFile({
    file,
    known,
    document,
    scan: { task, settings, identity, at },
  }: FileScan): Promise<FileOutcome | null> {
    const kind = documentKindOf(file.path);
    if (kind === null) {
      return null;
    }
    if (sharingOf(kind, file.size, settings) !== "shared") {
      return {
        stamp: { path: file.path, stamp: file.stamp, state: "refused" },
        write: null,
      };
    }
    const read = await this.source.read({
      taskId: task.taskId,
      path: file.path,
      maxBytes: settings.maxBytes,
    });
    if (read === null) {
      return null;
    }
    const stamp = { path: file.path, stamp: read.stamp };
    const content = read.complete
      ? await this.shareable.contentOf(file.path, read.bytes)
      : null;
    if (content === null) {
      return { stamp: { ...stamp, state: "refused" }, write: null };
    }
    const tracked: DocumentFileStamp = { ...stamp, state: "tracked" };
    if (document === null) {
      return {
        stamp: tracked,
        write: DocumentAggregate.create({
          id: randomUUID(),
          taskId: task.taskId,
          path: file.path,
          ...content,
          identity,
          at,
        }),
      };
    }
    if (document.holds(content.contentHash) && known?.state === "tracked") {
      return { stamp: tracked, write: null };
    }
    document.write(content, { identity, at });
    return { stamp: tracked, write: document };
  }
}
