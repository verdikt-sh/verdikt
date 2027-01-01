import { Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type BrowsedItem,
  type DeviceStorageChoices,
  DeviceStorageService,
  type MayLeave,
  type MeasuredSize,
  type StoredItem,
  type StoredSize,
} from "@repo/core/modules/device-storage/device-storage.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import type { KeepingRules } from "@repo/core/modules/team/domain/member-document-copy/document-keeping.types";
import { DocumentKeepingDomainService } from "@repo/core/modules/team/domain/services/document-keeping/document-keeping.domain-service";
import {
  type HeldMemberDocument,
  HeldMemberDocumentsService,
} from "@repo/core/modules/team/services/member-document-copy/held-member-documents.service";
import { MemberDocumentCopyService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy.service";
import {
  MEMBER_DOCUMENTS_KIND,
  MemberDocumentRulesService,
} from "@repo/core/modules/team/services/member-document-rules/member-document-rules.service";
import { MemberRowsSizeService } from "@repo/core/modules/team/services/member-storage/member-rows-size.service";

const MEMBER_ROWS_KIND = "member-rows";

interface Measured {
  orgId: string;
  bytes: number;
  count: number;
}

function measureOf(parts: readonly Measured[]): MeasuredSize {
  const byScope = new Map<string, StoredSize>();
  const total: StoredSize = { bytes: 0, count: 0 };
  for (const { orgId, bytes, count } of parts) {
    const scoped = byScope.get(orgId) ?? { bytes: 0, count: 0 };
    byScope.set(orgId, {
      bytes: scoped.bytes + bytes,
      count: scoped.count + count,
    });
    total.bytes += bytes;
    total.count += count;
  }
  return {
    ...total,
    byScope: [...byScope].map(([scope, size]) => ({ scope, ...size })),
  };
}

@Injectable()
export class MemberStorageService implements OnModuleInit {
  public constructor(
    private readonly storage: DeviceStorageService,
    private readonly held: HeldMemberDocumentsService,
    private readonly copies: MemberDocumentCopyService,
    private readonly rules: MemberDocumentRulesService,
    private readonly keeping: DocumentKeepingDomainService,
    private readonly rows: MemberRowsSizeService,
    private readonly tasks: TaskService,
    private readonly server: ServerService,
    private readonly clock: ClockService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: MEMBER_DOCUMENTS_KIND,
      measure: () => this.measureDocuments(),
      list: () => this.listDocuments(),
      leavingUnder: (choices) => this.documentsLeavingUnder(choices),
      remove: (ids, mayLeave) => this.removeDocuments(ids, mayLeave),
    });
    this.storage.register({
      name: MEMBER_ROWS_KIND,
      measure: () => this.measureRows(),
      list: () => this.listRows(),
      leavingUnder: null,
      remove: null,
    });
  }

  private async measureDocuments(): Promise<MeasuredSize> {
    const held = await this.held.findHeld();
    return measureOf(
      held.map(({ orgId, size }) => ({ orgId, bytes: size, count: 1 })),
    );
  }

  private async listDocuments(): Promise<BrowsedItem[]> {
    const held = await this.held.findHeld();
    return this.browsed(
      held,
      await this.rules.read(held.map(({ orgId }) => orgId)),
    );
  }

  private async documentsLeavingUnder(
    choices: DeviceStorageChoices,
  ): Promise<BrowsedItem[]> {
    const held = await this.held.findHeld();
    const rules = await this.rules.under(
      choices,
      held.map(({ orgId }) => orgId),
    );
    const now = this.clock.now();
    return this.browsed(
      held.filter((document) =>
        this.keeping.isLeaving(
          { ...document, now },
          this.keeping.keepingOf(document, rules),
        ),
      ),
      rules,
    );
  }

  private async browsed(
    held: readonly HeldMemberDocument[],
    rules: KeepingRules,
  ): Promise<BrowsedItem[]> {
    const names = await this.namesIn(new Set(held.map(({ orgId }) => orgId)));
    return held.map((document) => {
      const keeping = this.keeping.keepingOf(document, rules);
      return {
        kind: MEMBER_DOCUMENTS_KIND,
        id: document.documentId,
        name: document.path,
        bytes: document.size,
        taskId: document.taskId,
        taskTitle: document.taskTitle,
        person: names.get(document.orgId)?.get(document.owner) ?? null,
        repository: document.repoName,
        organisationId: document.orgId,
        isPersonal: false,
        archivedAt: document.archivedAt?.getTime() ?? null,
        lastOpenedAt: document.lastOpenedAt.getTime(),
        where: "both",
        comesBack: "server",
        writtenAt: document.copiedAt.getTime(),
        isWaiting: false,
        isHeldOpen: false,
        isKept: this.keeping.isKept(keeping),
        leavesAt: this.keeping.leavesAt(document, keeping)?.getTime() ?? null,
      };
    });
  }

  private async removeDocuments(
    ids: readonly string[],
    mayLeave: MayLeave,
  ): Promise<StoredSize> {
    const asked = new Set(ids);
    const held = (await this.held.findHeld()).filter(({ documentId }) =>
      asked.has(documentId),
    );
    const removed = await this.copies.release(
      held,
      async (document) =>
        (await mayLeave(document.documentId)) && !(await this.isKept(document)),
    );
    this.copies.show();
    return {
      bytes: removed.reduce((sum, { size }) => sum + size, 0),
      count: removed.length,
    };
  }

  private async isKept(document: HeldMemberDocument): Promise<boolean> {
    return (
      (await this.storage.choices()) === null ||
      this.keeping.isKept(
        this.keeping.keepingOf(
          document,
          await this.rules.read([document.orgId]),
        ),
      )
    );
  }

  private async measureRows(): Promise<MeasuredSize> {
    const rows = await this.rows.byTask();
    return measureOf(
      rows.map(({ orgId, bytes, rows: count }) => ({ orgId, bytes, count })),
    );
  }

  private async listRows(): Promise<StoredItem[]> {
    const rows = await this.rows.byTask();
    const [names, mine] = await Promise.all([
      this.namesIn(new Set(rows.map(({ orgId }) => orgId))),
      this.tasks.summaries(),
    ]);
    const titles = new Map(mine.map(({ taskId, title }) => [taskId, title]));
    return rows.map((row) => {
      const title = row.title ?? titles.get(row.taskId) ?? null;
      return {
        kind: MEMBER_ROWS_KIND,
        id: row.taskId,
        name: title ?? "Comments",
        bytes: row.bytes,
        taskId: row.taskId,
        taskTitle: title,
        person:
          row.owner === null
            ? null
            : (names.get(row.orgId)?.get(row.owner) ?? null),
        repository: row.repoName,
        organisationId: row.orgId,
        isPersonal: false,
        archivedAt: row.archivedAt?.getTime() ?? null,
        lastOpenedAt: null,
        where: "both",
        comesBack: "server",
        writtenAt: null,
        isWaiting: false,
        isHeldOpen: false,
      };
    });
  }

  private async namesIn(
    orgIds: ReadonlySet<string>,
  ): Promise<ReadonlyMap<string, ReadonlyMap<string, string>>> {
    return new Map(
      await Promise.all(
        [...orgIds].map(
          async (orgId) =>
            [orgId, await this.server.memberNames(orgId)] as const,
        ),
      ),
    );
  }
}
