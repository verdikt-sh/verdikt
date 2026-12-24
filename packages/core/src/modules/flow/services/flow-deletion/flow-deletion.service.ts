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
import type {
  ListedLocalFile,
  LocalFileChange,
} from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import {
  FlowCatalogService,
  type FoundRead,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowCommitService } from "@repo/core/modules/flow/services/flow-commit/flow-commit.service";
import { FlowConversationsService } from "@repo/core/modules/flow/services/flow-conversations/flow-conversations.service";
import { flowDirOf } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import {
  FlowLocalChangesService,
  type LocalFilesDiscarded,
} from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";

export interface FlowDeletion {
  id: string;
  files: readonly ListedLocalFile[];
}

interface DeletableFiles {
  root: string;
  base: RepoBase | null;
  files: LocalFileChange[];
  onlyWith: string;
}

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
    private readonly repos: RepoService,
    private readonly events: EventBus,
  ) {}

  public async listed(id: string): Promise<ListedLocalFile[] | null> {
    const found = await this.catalog.find(id);
    const deletable = found === null ? null : await this.filesOf(found);
    return deletable === null ? null : this.localChanges.listed(deletable);
  }

  public async delete({
    id,
    files: listed,
  }: FlowDeletion): Promise<LocalFilesDiscarded> {
    const found = await this.catalog.find(id);
    if (found === null) {
      throw new FlowNotFoundException("no flow to delete has this id", {
        metadata: { id },
      });
    }
    const deletable = await this.filesOf(found);
    if (deletable === null) {
      throw new FlowNotDeletedException("this flow is committed or shared", {
        metadata: { id },
      });
    }
    const deleted = await this.localChanges.discard({ ...deletable, listed });
    if (deleted === null) {
      throw new FlowFileNotDeletedException("a flow could not be deleted", {
        metadata: { id },
      });
    }
    await this.newFlows.forget(id);
    this.events.publish(
      new FlowDeletedEvent(id, await this.conversations.thatWrote(id)),
    );
    return deleted;
  }

  private async filesOf(found: FoundRead): Promise<DeletableFiles | null> {
    const { place, flow, base } = found;
    const deletable = await this.commits.deletableIn({
      place,
      flows: [flow],
      base,
    });
    if (!deletable.has(flow.ref.name)) {
      return null;
    }
    const root = flowDirOf(place);
    const own = relative(root, join(place.folder, flow.file));
    return {
      root,
      base,
      files: [own, ...(await this.scriptsOnlyItRuns(found, own))].map(
        (path): LocalFileChange => ({ path, change: "new", discarded: true }),
      ),
      onlyWith: own,
    };
  }

  private async scriptsOnlyItRuns(
    { place, flow, base }: FoundRead,
    own: string,
  ): Promise<string[]> {
    const root = flowDirOf(place);
    const shared = await this.scriptsOfOthers({ place, flow });
    if (shared === null) {
      return [];
    }
    const scripts = this.copies
      .scriptsOf({
        definition: flow.definition,
        level: place.level,
        text: (await this.localChanges.workingTreeText(root, own)) ?? "",
      })
      .filter((path) => !shared.has(path));
    const deletable = await Promise.all(
      scripts.map(async (path) => {
        const { kind } = await this.disk.scriptAt({ place: root, path });
        return (
          kind === "file" &&
          (place.repoPath === null ||
            !(await this.commits.isCommitted({ root, base, path })))
        );
      }),
    );
    const uncommitted = scripts.filter((_path, index) => deletable[index]);
    return place.repoPath === null
      ? uncommitted
      : this.heldByGit({ root, base, paths: uncommitted });
  }

  private async scriptsOfOthers({
    place,
    flow,
  }: Pick<FoundRead, "place" | "flow">): Promise<ReadonlySet<string> | null> {
    const [{ flows, locals }, onDisk] = await Promise.all([
      this.catalog.read(place),
      this.disk.files(place.folder),
    ]);
    const others = [
      ...flows,
      ...[...locals.values()].map((local) => local.flow),
      ...onDisk,
    ].filter(({ file }) => file !== flow.file);
    return others.some(({ definition }) => definition === null)
      ? null
      : new Set(
          others.flatMap(({ definition }) =>
            this.copies.scriptsRunBy(definition, place.level),
          ),
        );
  }

  private async heldByGit({
    root,
    base,
    paths,
  }: Pick<DeletableFiles, "root" | "base"> & {
    paths: string[];
  }): Promise<string[]> {
    if (base === null || paths.length === 0) {
      return [];
    }
    const [held, recased] = await Promise.all([
      this.repos.heldFiles({ root, paths }),
      this.repos.recasedFiles({ root, commit: base.commit, paths }),
    ]);
    return paths.filter(
      (path) => held?.has(path) === true && recased?.has(path) === false,
    );
  }
}
