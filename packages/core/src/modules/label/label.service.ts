import { Injectable } from "@nestjs/common";
import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";
import type { RenamedLabel } from "@repo/core/modules/label/domain/label-names/label-names.types";
import {
  LabelEditService,
  type MemberTasksForgotten,
} from "@repo/core/modules/label/services/label-edit/label-edit.service";
import { LabelNameOutboxService } from "@repo/core/modules/label/services/label-outbox/label-name-outbox.service";
import { TaskLabelOutboxService } from "@repo/core/modules/label/services/label-outbox/task-label-outbox.service";
import { LabelReadService } from "@repo/core/modules/label/services/label-read/label-read.service";
import {
  LabelRemoteService,
  type ReceivedLabelRows,
} from "@repo/core/modules/label/services/label-remote/label-remote.service";
import { LabelRenameService } from "@repo/core/modules/label/services/label-rename/label-rename.service";
import {
  LabelWatchService,
  type WatchLabelsOptions,
} from "@repo/core/modules/label/services/label-watch/label-watch.service";
import type { Label } from "@repo/sdk/label";

export { LabelsSavedEvent } from "@repo/core/modules/label/domain/label-set/labels-saved.event";

@Injectable()
export class LabelService {
  public constructor(
    private readonly edits: LabelEditService,
    private readonly renames: LabelRenameService,
    private readonly changes: LabelWatchService,
    private readonly reads: LabelReadService,
    private readonly taskOutbox: TaskLabelOutboxService,
    private readonly nameOutbox: LabelNameOutboxService,
    private readonly remote: LabelRemoteService,
  ) {}

  public syncOutboxes(): SyncOutbox[] {
    return [this.taskOutbox, this.nameOutbox];
  }

  public receive(rows: ReceivedLabelRows): Promise<void> {
    return this.remote.receive(rows);
  }

  public async leaveOrganisation(orgId: string): Promise<void> {
    await this.edits.leaveOrganisation(orgId);
    await this.renames.leaveOrganisation(orgId);
  }

  public forgetMemberTasks(input: MemberTasksForgotten): Promise<void> {
    return this.edits.forgetMemberTasks(input);
  }

  public shownOn(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly Label[]>> {
    return this.reads.shownOn(taskIds);
  }

  public renamedIn(orgId: string | null): Promise<RenamedLabel[]> {
    return this.reads.renamedIn(orgId);
  }

  public watchChanges(
    options: WatchLabelsOptions,
  ): AsyncGenerator<{ revision: number }> {
    return this.changes.watch(options);
  }
}
