import { Injectable } from "@nestjs/common";
import {
  type SyncOutbox,
  type SyncOutboxEntry,
  syncOutboxNamed,
  type SyncUploadScope,
  type SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { LabelService } from "@repo/core/modules/label/label.service";
import type { SyncMutationName } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  SYNC_UPLOAD_PHASES,
  type SyncUploadPhase,
  type SyncUploadTotals,
} from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import type { DocumentSettings } from "@repo/server-contract/document-path";

const WAITING_PHASES: readonly SyncUploadPhase[] = [
  "tasks",
  "threads",
  "comments",
];

export interface SyncEntriesInput {
  name: SyncMutationName;
  ids: readonly string[];
}

@Injectable()
export class SyncOutboxesService {
  private readonly outboxes: readonly SyncOutbox[];

  public constructor(
    tasks: TaskService,
    labels: LabelService,
    comments: CommentService,
    private readonly documents: ShareableDocumentService,
    activities: TaskActivityService,
    automations: AutomationService,
    withdrawals: SyncWithdrawalOutboxService,
  ) {
    const outboxes = [
      ...tasks.syncOutboxes(),
      ...labels.syncOutboxes(),
      ...comments.syncOutboxes(),
      ...documents.syncOutboxes(),
      ...activities.syncOutboxes(),
      ...automations.syncOutboxes(),
    ];
    this.outboxes = outboxes.map((outbox, index) =>
      outboxes.findIndex(({ name }) => name === outbox.name) === index
        ? withdrawals.before(outbox)
        : outbox,
    );
    if (this.outboxes.length !== SYNC_UPLOAD_PHASES.length) {
      throw new Error("each upload phase needs exactly one outbox");
    }
  }

  public of(phase: SyncUploadPhase): SyncOutbox {
    const outbox = this.outboxes[SYNC_UPLOAD_PHASES.indexOf(phase)];
    if (outbox === undefined) {
      throw new Error(`no outbox for the ${phase} phase`);
    }
    return outbox;
  }

  public named(name: SyncMutationName): SyncOutbox {
    return syncOutboxNamed(this.outboxes, name);
  }

  public async entriesOf(
    writer: SyncWriter,
    { name, ids }: SyncEntriesInput,
  ): Promise<SyncOutboxEntry[]> {
    const pages = await Promise.all(
      this.outboxes
        .filter((outbox) => outbox.name === name)
        .map((outbox) => outbox.outboxPage({ ...writer, ids }, ids.length)),
    );
    return pages.flat();
  }

  public all(): readonly SyncOutbox[] {
    return this.outboxes;
  }

  public follow(orgId: string, settings: DocumentSettings): Promise<void> {
    return this.documents.follow(orgId, settings);
  }

  public async open(orgId: string): Promise<void> {
    for (const outbox of this.outboxes) {
      await outbox.open(orgId);
    }
  }

  public async close(orgId: string): Promise<void> {
    for (const outbox of this.outboxes) {
      await outbox.close(orgId);
    }
  }

  public async waiting(writer: SyncWriter): Promise<number> {
    const counts = await Promise.all(
      WAITING_PHASES.map((phase) => this.of(phase).waiting(writer)),
    );
    return counts.reduce((sum, count) => sum + count, 0);
  }

  public async waitingInAll(writer: SyncWriter): Promise<number> {
    const counts = await Promise.all(
      this.outboxes.map((outbox) => outbox.waiting(writer)),
    );
    return counts.reduce((sum, count) => sum + count, 0);
  }

  public async waitingToResend(writer: SyncWriter): Promise<SyncUploadTotals> {
    const [tasks, documents] = await Promise.all([
      this.of("tasks").waiting(writer),
      this.of("displayed").waiting(writer),
    ]);
    return { tasks, documents };
  }

  public async totals(input: SyncUploadScope): Promise<SyncUploadTotals> {
    const documents = await this.documents.inventory(input);
    const tasks = await this.of("tasks").uploadCount(input);
    return { tasks, documents };
  }
}
