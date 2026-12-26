import { Inject, Injectable } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import {
  VARIANT_DISK_PORT,
  type VariantCopyInput,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { DocumentNameDomainService } from "@repo/core/modules/variant/domain/services/document-name/document-name.domain-service";
import {
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { EarlierVersionService } from "@repo/core/modules/variant/services/earlier-version/earlier-version.service";

export interface KeptDocumentsInput {
  taskFolder: string;
  step: VariantStepPlace;
  slug: string;
}

export interface WrittenArtifact {
  name: string;
  path: string;
}

interface DocumentCopy extends VariantCopyInput {
  step: VariantStepPlace;
}

interface TakenPlace extends DocumentCopy {
  aside: string | null;
}

const FIRST_NUMBER = 2;

@Injectable()
export class VariantDocumentsService {
  public constructor(
    private readonly places: VariantPlaceDomainService,
    private readonly names: DocumentNameDomainService,
    private readonly earlier: EarlierVersionService,
    private readonly comments: CommentService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
  ) {}

  public async sinceStart(
    step: VariantStepPlace,
    folder: string,
  ): Promise<string[]> {
    const start = this.startOf(step);
    const names = await this.disk.files(folder);
    const same = await inBatches(names, {
      size: FILE_READS_AT_ONCE,
      map: (name) => this.same(`${folder}/${name}`, `${start}/${name}`),
    });
    return names.filter((_name, index) => same[index] === false);
  }

  public async merged({
    taskFolder,
    step,
    slug,
  }: KeptDocumentsInput): Promise<boolean> {
    const start = this.startOf(step);
    const winner = this.places.documentsOf(this.places.folderOf(step, slug));
    if (!(await this.disk.exists(winner))) {
      return true;
    }
    for (const name of await this.disk.files(start)) {
      const path = `${taskFolder}/${name}`;
      if (
        !(await this.disk.exists(`${winner}/${name}`)) &&
        (await this.same(path, `${start}/${name}`)) &&
        !(await this.disk.remove(path))
      ) {
        return false;
      }
    }
    for (const name of await this.disk.files(winner)) {
      const from = `${winner}/${name}`;
      const to = `${taskFolder}/${name}`;
      if (await this.same(from, `${start}/${name}`)) {
        continue;
      }
      const changedSince =
        (await this.disk.exists(to)) &&
        !(await this.same(to, `${start}/${name}`)) &&
        !(await this.same(from, to));
      const written = changedSince
        ? await this.takenOver({ step, from, to, aside: null })
        : await this.copied({ step, from, to });
      if (!written) {
        return false;
      }
    }
    return true;
  }

  public async artifactsAdopted(
    { taskFolder, step, slug }: KeptDocumentsInput,
    artifacts: readonly WrittenArtifact[],
  ): Promise<boolean> {
    const start = this.startOf(step);
    const winner = this.places.documentsOf(this.places.folderOf(step, slug));
    for (const { name, path: from } of artifacts) {
      const to = `${taskFolder}/${name}`;
      const winnersOwn =
        (await this.disk.exists(`${winner}/${name}`)) &&
        !(await this.same(`${winner}/${name}`, `${start}/${name}`));
      const adopted = winnersOwn
        ? await this.added({ step, from, to })
        : await this.takenOver({
            step,
            from,
            to,
            aside: (await this.same(to, `${start}/${name}`))
              ? await this.asideOf({ taskFolder, step }, name)
              : null,
          });
      if (!adopted) {
        return false;
      }
    }
    return true;
  }

  public async added({ step, from, to }: DocumentCopy): Promise<boolean> {
    return (await this.disk.exists(to)) && !(await this.same(from, to))
      ? this.copiedBeside({ step, from, to })
      : this.copied({ step, from, to });
  }

  private async takenOver({
    step,
    from,
    to,
    aside,
  }: TakenPlace): Promise<boolean> {
    if (await this.same(from, to)) {
      return this.copied({ step, from, to });
    }
    const setAside =
      !(await this.disk.exists(to)) ||
      (aside === null
        ? await this.copiedBeside({ step, from: to, to })
        : await this.added({ step, from: to, to: aside }));
    return setAside && this.copied({ step, from, to });
  }

  private async copiedBeside({
    step,
    from,
    to,
  }: DocumentCopy): Promise<boolean> {
    for (let next = FIRST_NUMBER; ; next += 1) {
      const path = this.names.numbered(to, next);
      if (!(await this.disk.exists(path)) || (await this.same(from, path))) {
        return this.copied({ step, from, to: path });
      }
    }
  }

  private async copied({ step, from, to }: DocumentCopy): Promise<boolean> {
    if (
      !(await this.same(from, to)) &&
      !(await this.disk.copyFile({ from, to }))
    ) {
      return false;
    }
    await this.comments.moveDocument({
      taskId: step.taskId,
      from: this.places.pathIn(step.worktree, from),
      to: this.places.pathIn(step.worktree, to),
    });
    return true;
  }

  private async asideOf(
    { taskFolder, step }: Pick<KeptDocumentsInput, "taskFolder" | "step">,
    name: string,
  ): Promise<string | null> {
    const folder = await this.earlier.folderOf(step, name);
    return folder === null ? null : `${taskFolder}/${folder}/${name}`;
  }

  private startOf(step: VariantStepPlace): string {
    return this.places.documentsOf(this.places.startFolder(step));
  }

  private same(from: string, to: string): Promise<boolean> {
    return this.disk.sameFile({ from, to });
  }
}
