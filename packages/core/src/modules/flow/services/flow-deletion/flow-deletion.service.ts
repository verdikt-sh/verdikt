import { join, relative } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FlowDeletedEvent } from "@repo/core/modules/flow/domain/flow/flow-deleted.event";
import {
  FlowFileNotDeletedException,
  FlowNotDeletedException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FlowFile } from "@repo/core/modules/flow/domain/flow/flow.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import {
  FlowCatalogService,
  type FoundRead,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowCommitService } from "@repo/core/modules/flow/services/flow-commit/flow-commit.service";
import { FlowConversationsService } from "@repo/core/modules/flow/services/flow-conversations/flow-conversations.service";
import { flowDirOf } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import { FlowLocalChangesService } from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";

@Injectable()
export class FlowDeletionService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly catalog: FlowCatalogService,
    private readonly commits: FlowCommitService,
    private readonly copies: LocalCopyDomainService,
    private readonly localChanges: FlowLocalChangesService,
    private readonly newFlows: FlowNewService,
    private readonly conversations: FlowConversationsService,
    private readonly events: EventBus,
  ) {}

  public async delete(id: string): Promise<void> {
    const found = await this.catalog.find(id);
    if (found === null) {
      throw new FlowNotFoundException("no flow to delete has this id", {
        metadata: { id },
      });
    }
    const { place, flow, base } = found;
    const deletable = await this.commits.deletableIn({
      place,
      flows: [flow],
      base,
    });
    if (!deletable.has(flow.ref.name)) {
      throw new FlowNotDeletedException("this flow is committed or shared", {
        metadata: { id },
      });
    }
    const root = flowDirOf(place);
    const scripts = await this.scriptsOnlyItRuns(found);
    const path = relative(root, join(place.folder, flow.file));
    if (!(await this.disk.removeFile({ place: root, path }))) {
      throw new FlowFileNotDeletedException(
        "a flow's file could not be deleted",
        { metadata: { id } },
      );
    }
    for (const script of scripts) {
      await this.disk.removeFile({ place: root, path: script });
    }
    await this.newFlows.forget(id);
    this.events.publish(
      new FlowDeletedEvent(id, await this.conversations.thatWrote(id)),
    );
  }

  private async scriptsOnlyItRuns({
    place,
    flow,
    base,
  }: FoundRead): Promise<string[]> {
    const root = flowDirOf(place);
    const files = await this.disk.files(place.folder);
    const scriptsOf = async (file: FlowFile): Promise<string[]> =>
      this.copies.scriptsOf({
        definition: file.definition,
        level: place.level,
        text:
          (await this.localChanges.workingTreeText(
            root,
            relative(root, join(place.folder, file.file)),
          )) ?? "",
      });
    const runs = await Promise.all(
      files.map(async (file) => ({
        own: file.file === flow.file,
        scripts: await scriptsOf(file),
      })),
    );
    const shared = new Set(
      runs.filter(({ own }) => !own).flatMap(({ scripts }) => scripts),
    );
    const only = runs
      .filter(({ own }) => own)
      .flatMap(({ scripts }) => scripts)
      .filter((path) => !shared.has(path));
    const found = await Promise.all(
      only.map(async (path) => ({
        path,
        kind: (await this.disk.scriptAt({ place: root, path })).kind,
        committed:
          place.repoPath !== null &&
          (await this.commits.isCommitted({ root, base, path })),
      })),
    );
    return found
      .filter(({ kind, committed }) => kind === "file" && !committed)
      .map(({ path }) => path);
  }
}
