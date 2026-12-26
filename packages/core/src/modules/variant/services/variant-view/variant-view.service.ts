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
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import {
  type VariantArtifactFile,
  VariantArtifactsService,
} from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import { VariantDocumentsService } from "@repo/core/modules/variant/services/variant-documents/variant-documents.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  namesAVariant,
  type VariantDir,
  type VariantStepDir,
} from "@repo/sdk/variant-path";
import { documentKindOf } from "@repo/server-contract/document-path";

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
  slug: string;
  added: number;
  removed: number;
  files: VariantChangedFile[];
  artifacts: VariantArtifact[];
}

export interface VariantStepRead {
  fromStart: boolean;
  variants: VariantChanges[];
  documents: VariantArtifact[];
}

export interface VariantStepInput {
  taskId: string;
  step: VariantStepDir | null;
}

export interface VariantFileDiffInput {
  taskId: string;
  dir: VariantDir | null;
  path: string;
}

export type VariantDiff = ScriptDiff;

interface Commits {
  start: string;
  variant: string;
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
    private readonly documents: VariantDocumentsService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
  ) {}

  public async step({
    taskId,
    step: dir,
  }: VariantStepInput): Promise<VariantStepRead | null> {
    const worktree = dir === null ? null : await this.worktreeOf(taskId);
    if (worktree === null || dir === null) {
      return null;
    }
    const step = { worktree, taskId, ...dir };
    const root = this.places.stepFolder(step);
    const slugs = (await this.disk.folders(root)).filter((slug) =>
      namesAVariant({ ...dir, slug }),
    );
    const start = await this.git.commitOf({
      root: worktree,
      revision: this.places.startRef(step),
    });
    const [variants, documents] = await Promise.all([
      Promise.all(slugs.map((slug) => this.changesOf({ step, slug }, start))),
      start === null ? [] : this.documentsOf(step),
    ]);
    return {
      fromStart: start !== null,
      variants: variants.filter((variant) => variant !== null),
      documents,
    };
  }

  private async changesOf(
    place: VariantDirPlace,
    start: string | null,
  ): Promise<VariantChanges | null> {
    const { step, slug } = place;
    const [variant, artifacts] = await Promise.all([
      start === null
        ? null
        : this.git.commitOf({
            root: step.worktree,
            revision: this.places.refOf(step, slug),
          }),
      this.artifactsOf(place),
    ]);
    if (variant === null && artifacts.length === 0) {
      return null;
    }
    const files =
      start === null || variant === null
        ? []
        : await this.changedFiles(place, { start, variant });
    return {
      slug,
      added: total(files, "added"),
      removed: total(files, "removed"),
      files: files.map(({ path, change, added, removed }) => ({
        path,
        change,
        added,
        removed,
      })),
      artifacts,
    };
  }

  private async documentsOf(
    step: VariantStepPlace,
  ): Promise<VariantArtifact[]> {
    const folder = await this.worktrees.taskFolderOf(step.taskId);
    if (folder === null) {
      return [];
    }
    const taskFolder = `${step.worktree}/${folder}`;
    const written = await this.documents.sinceStart(step, taskFolder);
    return this.listed(
      step,
      written
        .filter((name) => documentKindOf(name) !== null)
        .map((name) => ({ name, path: `${taskFolder}/${name}` })),
    );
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
    const changed = await this.changedFiles(place, commits);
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
  }: Omit<VariantFileDiffInput, "path">): Promise<VariantDirPlace | null> {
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
    { start, variant }: Commits,
  ): Promise<GitChange[]> {
    const [files, documents] = await Promise.all([
      this.git.changesBetween({
        root: step.worktree,
        from: start,
        to: variant,
      }),
      this.worktrees.taskFolderOf(step.taskId),
    ]);
    if (files === null) {
      throw new Error("Git could not list what the variant changed.");
    }
    return files
      .filter(
        ({ path }) => documents === null || !path.startsWith(`${documents}/`),
      )
      .toSorted((left, right) => left.path.localeCompare(right.path));
  }

  private async artifactsOf({
    step,
    slug,
  }: VariantDirPlace): Promise<VariantArtifact[]> {
    return this.listed(step, await this.artifacts.artifactsOf(step, slug));
  }

  private async listed(
    step: VariantStepPlace,
    files: readonly VariantArtifactFile[],
  ): Promise<VariantArtifact[]> {
    const read = await Promise.all(
      files.map(async ({ name, path }) => {
        const stat = await this.disk.statOf(path);
        return stat === null
          ? null
          : { name, path: this.places.pathIn(step.worktree, path), ...stat };
      }),
    );
    return read.filter((file) => file !== null);
  }
}
