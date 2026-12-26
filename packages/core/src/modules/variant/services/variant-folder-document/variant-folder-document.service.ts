import { Inject, Injectable } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import {
  FlowService,
  type VariantFolderView,
} from "@repo/core/modules/flow/flow.service";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { DocumentNameDomainService } from "@repo/core/modules/variant/domain/services/document-name/document-name.domain-service";
import {
  type VariantDirPlace,
  VariantPlaceDomainService,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import {
  type VariantArtifactFile,
  VariantArtifactsService,
} from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import {
  type TaskFileDeletion,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";
import { variantDirIn, variantDirOf } from "@repo/sdk/variant-path";
import { isTaskDocument } from "@repo/server-contract/document-path";

export interface VariantDocument {
  name: string;
  path: string;
  modifiedAt: string;
}

const SECOND = 2;

function isDocument({ name }: Pick<VariantArtifactFile, "name">): boolean {
  return !name.includes("/") && isTaskDocument(name);
}

function isSettled({ kept, over }: VariantFolderView): boolean {
  return kept !== null || over;
}

@Injectable()
export class VariantFolderDocumentService {
  private readonly chosen = new Map<string, VariantArtifactFile[]>();

  public constructor(
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly places: VariantPlaceDomainService,
    private readonly names: DocumentNameDomainService,
    private readonly artifacts: VariantArtifactsService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
  ) {}

  public async of(taskId: string): Promise<VariantDocument[]> {
    const worktree = await this.worktreeOf(taskId);
    if (worktree === null) {
      return [];
    }
    const files: VariantArtifactFile[] = [];
    for (const folder of await this.flows.variantFolders(taskId)) {
      files.push(...(await this.filesOf({ worktree, taskId }, folder)));
    }
    const listed = await inBatches(files, {
      size: FILE_READS_AT_ONCE,
      map: async ({ name, path }): Promise<VariantDocument[]> => {
        const stat = await this.disk.statOf(path);
        return stat === null
          ? []
          : [
              {
                name,
                path: this.places.pathIn(worktree, path),
                modifiedAt: stat.at,
              },
            ];
      },
    });
    return listed.flat();
  }

  public async deletableAmong(
    taskId: string,
    paths: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const folders = await this.flows.variantFolders(taskId);
    const settled = folders.filter(isSettled).map(({ dir }) => dir);
    return new Set(
      paths.filter((path) => {
        const dir = settled.find((each) => path.startsWith(`${each}/`));
        const file = dir === undefined ? "" : path.slice(dir.length + 1);
        return isDocument({ name: file.replace(/^documents\//u, "") });
      }),
    );
  }

  public async delete(
    taskId: string,
    paths: readonly string[],
  ): Promise<TaskFileDeletion[]> {
    const worktree = await this.worktreeOf(taskId);
    const deletable = await this.deletableAmong(taskId, paths);
    return inBatches(paths, {
      size: FILE_READS_AT_ONCE,
      map: async (path): Promise<TaskFileDeletion> => {
        if (worktree === null || !deletable.has(path)) {
          return "refused";
        }
        const file = `${worktree}/${path}`;
        if (!(await this.disk.exists(file))) {
          return "missing";
        }
        return (await this.disk.remove(file)) ? "deleted" : "read-only";
      },
    });
  }

  private async worktreeOf(taskId: string): Promise<string | null> {
    return (await this.worktrees.ownsFolder(taskId))
      ? ((await this.worktrees.placeOf(taskId))?.path ?? null)
      : null;
  }

  private async filesOf(
    task: { worktree: string; taskId: string },
    folder: VariantFolderView,
  ): Promise<VariantArtifactFile[]> {
    const dir = variantDirIn(folder.dir);
    const place = dir === null ? null : this.places.dirPlaceOf(task, dir);
    if (dir === null || place === null) {
      return [];
    }
    const key = `${task.worktree}/${variantDirOf(dir)}`;
    if (folder.kept === null) {
      this.chosen.delete(key);
      return this.read(place);
    }
    const files = this.chosen.get(key) ?? (await this.read(place));
    this.chosen.set(key, files);
    return files;
  }

  private async read({
    step,
    slug,
  }: VariantDirPlace): Promise<VariantArtifactFile[]> {
    const written = (await this.artifacts.writtenBy(step, slug)).filter(
      isDocument,
    );
    const taken = new Set(written.map(({ name }) => name));
    const changed = await this.artifacts.changedDocumentsOf(step, slug);
    return [
      ...written,
      ...changed.filter(isDocument).map(({ name, path }) => ({
        name: taken.has(name) ? this.names.numbered(name, SECOND) : name,
        path,
      })),
    ];
  }
}
