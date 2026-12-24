import { Inject, Injectable } from "@nestjs/common";
import { type GitChange, GitService } from "@repo/core/modules/git/git.service";
import {
  type ScriptDiff,
  TrustService,
} from "@repo/core/modules/trust/trust.service";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import {
  type VariantDirPlace,
  VariantPlaceDomainService,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import type { VariantDir } from "@repo/sdk/variant-path";

export interface VariantChangedFile {
  path: string;
  change: GitChange["change"];
  added: number | null;
  removed: number | null;
}

export interface VariantArtifact {
  name: string;
  path: string;
  bytes: number;
  at: string;
}

export interface VariantChanges {
  ref: string | null;
  added: number;
  removed: number;
  files: VariantChangedFile[];
  artifacts: VariantArtifact[];
}

export interface VariantFile extends VariantDir {
  file: string;
}

export interface VariantChangesInput {
  taskId: string;
  dir: VariantDir | null;
}

export interface VariantFileDiffInput extends VariantChangesInput {
  path: string;
}

export interface VariantCompareInput {
  taskId: string;
  left: VariantFile | null;
  right: VariantFile | null;
}

export type VariantDiff = ScriptDiff;

interface Commits {
  start: string;
  variant: string;
}

interface ChangedFilesInput extends Commits {
  taskId: string;
}

const DIFFED_FILE_MAX_BYTES = 4 * 1024 * 1024;

const NO_LINES: ScriptDiff = { added: 0, removed: 0, lines: [] };

function textOf(bytes: Uint8Array | null): string | null {
  return bytes === null || bytes.includes(0)
    ? null
    : new TextDecoder().decode(bytes);
}

function total(files: readonly GitChange[], side: "added" | "removed"): number {
  return files.reduce((sum, file) => sum + (file[side] ?? 0), 0);
}

@Injectable()
export class VariantViewService {
  public constructor(
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly trust: TrustService,
    private readonly places: VariantPlaceDomainService,
    private readonly artifacts: VariantArtifactsService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
  ) {}

  public async changes({
    taskId,
    dir,
  }: VariantChangesInput): Promise<VariantChanges | null> {
    const place = await this.placeOf({ taskId, dir });
    if (place === null) {
      return null;
    }
    const commits = await this.commitsOf(place);
    const listed = await this.artifactsOf(place);
    if (commits === null && listed.length === 0) {
      return null;
    }
    const files =
      commits === null
        ? []
        : await this.changedFiles(place, { taskId, ...commits });
    return {
      ref: commits === null ? null : this.places.refOf(place.step, place.slug),
      added: total(files, "added"),
      removed: total(files, "removed"),
      files: files.map(({ path, change, added, removed }) => ({
        path,
        change,
        added,
        removed,
      })),
      artifacts: listed,
    };
  }

  public async fileDiff({
    path,
    ...input
  }: VariantFileDiffInput): Promise<ScriptDiff | null> {
    const place = await this.placeOf(input);
    const commits = place === null ? null : await this.commitsOf(place);
    if (place === null || commits === null) {
      return null;
    }
    const changed = await this.changedFiles(place, {
      taskId: input.taskId,
      ...commits,
    });
    if (!changed.some((file) => file.path === path)) {
      return null;
    }
    const root = place.step.worktree;
    const [before, after] = await Promise.all(
      [commits.start, commits.variant].map(async (commit) => {
        const blob = await this.git.treeFile({
          root,
          commit,
          path,
          maxBytes: DIFFED_FILE_MAX_BYTES,
        });
        return blob === null ? "" : textOf(blob.bytes);
      }),
    );
    return this.diffOf(before ?? null, after ?? null);
  }

  public async compare({
    taskId,
    left,
    right,
  }: VariantCompareInput): Promise<ScriptDiff | null> {
    const worktree = await this.worktreeOf(taskId);
    const paths =
      worktree === null
        ? null
        : [left, right].map((side) => this.pathOf({ worktree, taskId }, side));
    const [leftPath = null, rightPath = null] = paths ?? [];
    if (leftPath === null || rightPath === null) {
      return null;
    }
    const [before, after] = await Promise.all(
      [leftPath, rightPath].map(async (path) => {
        const bytes = await this.disk.bytesOf(path);
        return bytes === null ? "" : textOf(bytes);
      }),
    );
    return this.diffOf(before ?? null, after ?? null);
  }

  private pathOf(
    task: { worktree: string; taskId: string },
    side: VariantFile | null,
  ): string | null {
    if (side === null) {
      return null;
    }
    const { file, ...dir } = side;
    const place = this.places.dirPlaceOf(task, dir);
    return place === null
      ? null
      : `${this.places.folderOf(place.step, place.slug)}/${file}`;
  }

  private diffOf(before: string | null, after: string | null): ScriptDiff {
    return before === null || after === null
      ? NO_LINES
      : this.trust.diffBetween(before, after);
  }

  private async worktreeOf(taskId: string): Promise<string | null> {
    return (await this.worktrees.placeOf(taskId))?.path ?? null;
  }

  private async placeOf({
    taskId,
    dir,
  }: VariantChangesInput): Promise<VariantDirPlace | null> {
    const worktree = dir === null ? null : await this.worktreeOf(taskId);
    return worktree === null || dir === null
      ? null
      : this.places.dirPlaceOf({ worktree, taskId }, dir);
  }

  private async commitsOf({
    step,
    slug,
  }: VariantDirPlace): Promise<Commits | null> {
    const root = step.worktree;
    const [start, variant] = await Promise.all([
      this.git.commitOf({ root, revision: this.places.startRef(step) }),
      this.git.commitOf({ root, revision: this.places.refOf(step, slug) }),
    ]);
    return start === null || variant === null ? null : { start, variant };
  }

  private async changedFiles(
    { step }: VariantDirPlace,
    { taskId, start, variant }: ChangedFilesInput,
  ): Promise<GitChange[]> {
    const [files, documents] = await Promise.all([
      this.git.changesBetween({
        root: step.worktree,
        from: start,
        to: variant,
      }),
      this.worktrees.taskFolderOf(taskId),
    ]);
    return (files ?? [])
      .filter(
        ({ path }) => documents === null || !path.startsWith(`${documents}/`),
      )
      .toSorted((left, right) => left.path.localeCompare(right.path));
  }

  private async artifactsOf({
    step,
    slug,
  }: VariantDirPlace): Promise<VariantArtifact[]> {
    const listed: VariantArtifact[] = [];
    for (const { name, path } of await this.artifacts.artifactsOf(step, slug)) {
      const stat = await this.disk.statOf(path);
      if (stat !== null) {
        listed.push({
          name,
          path: this.places.pathIn(step.worktree, path),
          ...stat,
        });
      }
    }
    return listed;
  }
}
