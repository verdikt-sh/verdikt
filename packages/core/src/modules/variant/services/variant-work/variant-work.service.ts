import { Inject, Injectable } from "@nestjs/common";
import { FILE_READS_AT_ONCE } from "@repo/core/libs/async/in-batches";
import type {
  VariantPlace,
  VariantStep,
} from "@repo/core/modules/flow/flow.service";
import {
  type GitChange,
  GitService,
  type GitTreeBlob,
} from "@repo/core/modules/git/git.service";
import {
  VARIANT_DISK_PORT,
  type VariantCopyInput,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import {
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import { VariantDocumentsService } from "@repo/core/modules/variant/services/variant-documents/variant-documents.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { variantDocumentsOf } from "@repo/sdk/variant-path";

export interface Workspace {
  worktree: string;
  taskFolder: string | null;
}

export interface StepWork {
  workspace: Workspace;
  step: VariantStepPlace;
  variantStep: VariantStep;
}

interface ReadBlob {
  path: string;
  blob: GitTreeBlob | null;
}

const KEPT_FILE_MAX_BYTES = 16 * 1024 * 1024;

const DOCUMENTS_NOT_SET_ASIDE =
  "The documents of the task could not be set aside.";

const DOCUMENTS_NOT_WRITTEN =
  "The documents of the variants could not be written.";

export class VariantWorkFailed extends Error {
  public static because(reason: string): never {
    throw new VariantWorkFailed(reason);
  }
}

@Injectable()
export class VariantWorkService {
  public constructor(
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly places: VariantPlaceDomainService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
    private readonly artifacts: VariantArtifactsService,
    private readonly documents: VariantDocumentsService,
  ) {}

  public async workOf(
    props: { taskId: string; variantStep: VariantStep },
    place: VariantPlace,
  ): Promise<StepWork | null> {
    const workspace = await this.workspaceOf(props.taskId);
    return workspace === null
      ? null
      : {
          workspace,
          step: this.places.stepOf(
            { worktree: workspace.worktree, taskId: props.taskId },
            place,
          ),
          variantStep: props.variantStep,
        };
  }

  public async workspaceOf(taskId: string): Promise<Workspace | null> {
    if (!(await this.worktrees.ownsFolder(taskId))) {
      return null;
    }
    const place = await this.worktrees.placeOf(taskId);
    if (place === null) {
      return null;
    }
    const folder = await this.worktrees.taskFolderOf(taskId);
    return {
      worktree: place.path,
      taskFolder: folder === null ? null : `${place.path}/${folder}`,
    };
  }

  public async settled(work: () => Promise<void>): Promise<unknown> {
    try {
      await work();
      return null;
    } catch (error) {
      return error;
    }
  }

  public async snapshot(
    worktree: string,
    { parent, name }: { parent: string; name: string },
  ): Promise<string> {
    return (
      (await this.git.snapshot({
        root: worktree,
        parent,
        message: `Verdikt variant snapshot: ${name}`,
      })) ?? VariantWorkFailed.because("Git could not snapshot the worktree.")
    );
  }

  public async startOf(worktree: string, theirs: string): Promise<string> {
    return (
      (await this.git.commitOf({ root: worktree, revision: `${theirs}^` })) ??
      VariantWorkFailed.because("Git could not read the start of the variant.")
    );
  }

  public async reffed(
    worktree: string,
    { ref, commit }: { ref: string; commit: string },
  ): Promise<void> {
    if (!(await this.git.setRef({ root: worktree, ref, commit }))) {
      VariantWorkFailed.because(`Git could not write the ref ${ref}.`);
    }
  }

  public async changes(
    worktree: string,
    { from, to }: { from: string; to: string },
  ): Promise<GitChange[]> {
    return (
      (await this.git.changesBetween({ root: worktree, from, to })) ??
      VariantWorkFailed.because("Git could not list what the variant changed.")
    );
  }

  public async keptAside(
    work: StepWork,
    {
      place,
      ...commits
    }: { place: VariantPlace; start: string; commit: string },
  ): Promise<void> {
    const { worktree } = work.workspace;
    const folder = this.places.folderOf(work.step, place.slug);
    const files = this.places.filesOf(folder);
    await this.disk.remove(files);
    const changes = await this.changes(worktree, {
      from: commits.start,
      to: commits.commit,
    });
    const paths = changes
      .filter(({ change }) => change !== "deleted")
      .map(({ path }) => path);
    for (let at = 0; at < paths.length; at += FILE_READS_AT_ONCE) {
      const blobs = await this.blobsOf(worktree, {
        commit: commits.commit,
        paths: paths.slice(at, at + FILE_READS_AT_ONCE),
      });
      for (const { path, blob } of blobs) {
        await this.fileKept(`${files}/${path}`, blob);
      }
    }
    await this.copiedOut(work, folder);
  }

  public async backToStart(
    work: StepWork,
    commits: { now: string; start: string; head: string },
  ): Promise<void> {
    const { worktree } = work.workspace;
    const reset = await this.git.resetHead({
      root: worktree,
      commit: commits.head,
    });
    const written = await this.git.writeTree({
      root: worktree,
      from: commits.now,
      to: commits.start,
    });
    if (!reset || !written) {
      VariantWorkFailed.because(
        "Git could not put the worktree back to the start snapshot.",
      );
    }
    const start = this.places.startFolder(work.step);
    const { taskFolder } = work.workspace;
    const documents = this.places.documentsOf(start);
    if (taskFolder !== null && (await this.disk.exists(documents))) {
      await this.disk.replace({ from: documents, to: taskFolder });
    }
    await this.stateBack(work, start);
  }

  public async copiedOut(work: StepWork, folder: string): Promise<void> {
    const { worktree, taskFolder } = work.workspace;
    await this.disk.ignoreAll(this.places.runsFolder(worktree));
    if (taskFolder !== null) {
      await this.setAside({
        from: taskFolder,
        to: this.places.documentsOf(folder),
      });
    }
    for (const path of work.variantStep.state) {
      await this.setAside({
        from: `${worktree}/${path}`,
        to: this.places.stateOf(folder, path),
      });
    }
  }

  public async winnerBack(work: StepWork, slug: string): Promise<void> {
    const { taskFolder } = work.workspace;
    if (taskFolder !== null) {
      const { step } = work;
      const back =
        (await this.documents.merged({ taskFolder, step, slug })) &&
        (await this.documents.artifactsAdopted(
          { taskFolder, step, slug },
          await this.artifacts.writtenBy(step, slug),
        ));
      if (!back) {
        VariantWorkFailed.because(DOCUMENTS_NOT_WRITTEN);
      }
    }
    await this.stateBack(work, this.places.folderOf(work.step, slug));
  }

  public async loserFiled(
    work: StepWork,
    { slug }: VariantPlace,
  ): Promise<void> {
    const { taskFolder } = work.workspace;
    if (
      work.variantStep.keep === "artifacts" &&
      taskFolder !== null &&
      !(await this.artifactsAdded(work.step, { taskFolder, slug }))
    ) {
      VariantWorkFailed.because(DOCUMENTS_NOT_WRITTEN);
    }
  }

  private async blobsOf(
    root: string,
    { commit, paths }: { commit: string; paths: readonly string[] },
  ): Promise<ReadBlob[]> {
    const read = async (path: string): Promise<ReadBlob> => ({
      path,
      blob: await this.git.treeFile({
        root,
        commit,
        path,
        maxBytes: KEPT_FILE_MAX_BYTES,
      }),
    });
    const readTogether = await Promise.all(paths.map(read));
    const blobs: ReadBlob[] = [];
    for (const one of readTogether) {
      blobs.push(one.blob?.mode === "unread" ? await read(one.path) : one);
    }
    return blobs;
  }

  private async fileKept(
    path: string,
    blob: GitTreeBlob | null,
  ): Promise<void> {
    if (
      blob?.mode === "file" &&
      blob.bytes !== null &&
      !(await this.disk.write({ path, bytes: blob.bytes }))
    ) {
      VariantWorkFailed.because(
        "The files of the variant could not be set aside.",
      );
    }
  }

  private async setAside(input: VariantCopyInput): Promise<void> {
    if (!(await this.disk.replace(input))) {
      VariantWorkFailed.because(DOCUMENTS_NOT_SET_ASIDE);
    }
  }

  private async artifactsAdded(
    step: VariantStepPlace,
    { taskFolder, slug }: { taskFolder: string; slug: string },
  ): Promise<boolean> {
    const into = `${taskFolder}/${variantDocumentsOf({ key: step.key, slug })}`;
    for (const { name, path } of await this.artifacts.artifactsOf(step, slug)) {
      const to = `${into}/${name}`;
      if (!(await this.documents.added({ step, from: path, to }))) {
        return false;
      }
    }
    return true;
  }

  private async stateBack(work: StepWork, folder: string): Promise<void> {
    for (const path of work.variantStep.state) {
      await this.disk.replace({
        from: this.places.stateOf(folder, path),
        to: `${work.workspace.worktree}/${path}`,
      });
    }
  }
}
