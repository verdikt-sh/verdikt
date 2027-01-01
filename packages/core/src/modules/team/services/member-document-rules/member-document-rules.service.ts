import { Injectable } from "@nestjs/common";
import {
  type DeviceStorageChoices,
  DeviceStorageService,
} from "@repo/core/modules/device-storage/device-storage.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import type {
  DocumentKeepRules,
  KeepingRules,
} from "@repo/core/modules/team/domain/member-document-copy/document-keeping.types";

export const MEMBER_DOCUMENTS_KIND = "member-documents";

const TASK_PIN = "task:";

const NOTHING_CHANGES: Omit<KeepingRules, "pickedUp"> = {
  loadOnHover: false,
  byOrganisation: new Map(),
  exceptions: [],
  pinnedTasks: new Set(),
  pinnedDocuments: new Set(),
};

@Injectable()
export class MemberDocumentRulesService {
  public constructor(
    private readonly storage: DeviceStorageService,
    private readonly tasks: TaskService,
  ) {}

  public async read(orgIds: Iterable<string>): Promise<KeepingRules> {
    return this.under(await this.storage.choices(), orgIds);
  }

  public async under(
    choices: DeviceStorageChoices | null,
    orgIds: Iterable<string>,
  ): Promise<KeepingRules> {
    const pickedUp = await this.tasks.pickedUp();
    const held = new Set(pickedUp.map(({ taskId }) => taskId));
    if (choices === null) {
      return { ...NOTHING_CHANGES, pickedUp: held };
    }
    const byOrganisation = new Map<string, DocumentKeepRules>();
    for (const orgId of new Set(orgIds)) {
      const { ahead, documentDays, onArchive } = this.storage.keepIn(
        choices,
        orgId,
      );
      byOrganisation.set(orgId, { ahead, documentDays, onArchive });
    }
    const pinned = choices.pinned
      .filter(({ kind }) => kind === MEMBER_DOCUMENTS_KIND)
      .map(({ id }) => id);
    return {
      loadOnHover: choices.loadOnHover,
      byOrganisation,
      exceptions: choices.exceptions,
      pinnedTasks: new Set(
        pinned.flatMap((id) =>
          id.startsWith(TASK_PIN) ? [id.slice(TASK_PIN.length)] : [],
        ),
      ),
      pinnedDocuments: new Set(pinned.filter((id) => !id.startsWith(TASK_PIN))),
      pickedUp: held,
    };
  }
}
