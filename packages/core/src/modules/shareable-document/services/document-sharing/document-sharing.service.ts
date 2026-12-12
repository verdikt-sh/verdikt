import { Injectable } from "@nestjs/common";
import type { NotShared } from "@repo/core/modules/shareable-document/domain/document/document.types";
import { DocumentSettingsService } from "@repo/core/modules/shareable-document/services/document-settings/document-settings.service";
import { DocumentSourceService } from "@repo/core/modules/shareable-document/services/document-source/document-source.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { documentKindOf, sharingOf } from "@repo/server-contract/document-path";

@Injectable()
export class DocumentSharingService {
  public constructor(
    private readonly tasks: TaskService,
    private readonly settings: DocumentSettingsService,
    private readonly source: DocumentSourceService,
  ) {}

  public async heldBack(taskId: string): Promise<NotShared[]> {
    const owner = await this.tasks.ownerOf(taskId);
    const settings = this.settings.followed(owner?.orgId ?? null);
    if (settings === null || (await this.tasks.isPickedUp(taskId))) {
      return [];
    }
    const files = await this.source.files({
      taskId,
      archived: await this.tasks.isArchived(taskId),
    });
    return (files ?? [])
      .flatMap(({ path, size }) => {
        const kind = documentKindOf(path);
        const sharing =
          kind === null ? "shared" : sharingOf(kind, size, settings);
        return kind === null || sharing === "shared"
          ? []
          : [
              {
                name: path.slice(path.lastIndexOf("/") + 1),
                kind,
                notShared: sharing.notShared,
                maxBytes: settings.maxBytes,
              },
            ];
      })
      .toSorted((left, right) => left.name.localeCompare(right.name));
  }
}
