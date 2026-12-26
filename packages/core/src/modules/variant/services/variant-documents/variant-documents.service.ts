import { Inject, Injectable } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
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

export interface KeptDocumentsInput {
  taskFolder: string;
  step: VariantStepPlace;
  slug: string;
}

export interface WrittenArtifact {
  name: string;
  path: string;
}

const FIRST_NUMBER = 2;

@Injectable()
export class VariantDocumentsService {
  public constructor(
    private readonly places: VariantPlaceDomainService,
    private readonly names: DocumentNameDomainService,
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
      if (
        (await this.same(from, `${start}/${name}`)) ||
        (await this.same(from, to))
      ) {
        continue;
      }
      const changedSince =
        (await this.disk.exists(to)) &&
        !(await this.same(to, `${start}/${name}`));
      const written = changedSince
        ? await this.takenOver({ from, to })
        : await this.disk.copyFile({ from, to });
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
      if (await this.same(from, to)) {
        continue;
      }
      const winnersOwn =
        (await this.disk.exists(`${winner}/${name}`)) &&
        !(await this.same(`${winner}/${name}`, `${start}/${name}`));
      const adopted = winnersOwn
        ? await this.added({ from, to })
        : await this.takenOver({ from, to });
      if (!adopted) {
        return false;
      }
    }
    return true;
  }

  public async added(input: VariantCopyInput): Promise<boolean> {
    if (await this.same(input.from, input.to)) {
      return true;
    }
    return (await this.disk.exists(input.to))
      ? this.copiedBeside(input)
      : this.disk.copyFile(input);
  }

  private async takenOver({ from, to }: VariantCopyInput): Promise<boolean> {
    return (
      (!(await this.disk.exists(to)) ||
        (await this.copiedBeside({ from: to, to }))) &&
      this.disk.copyFile({ from, to })
    );
  }

  private async copiedBeside({ from, to }: VariantCopyInput): Promise<boolean> {
    for (let next = FIRST_NUMBER; ; next += 1) {
      const path = this.names.numbered(to, next);
      if (await this.same(from, path)) {
        return true;
      }
      if (!(await this.disk.exists(path))) {
        return this.disk.copyFile({ from, to: path });
      }
    }
  }

  private startOf(step: VariantStepPlace): string {
    return this.places.documentsOf(this.places.startFolder(step));
  }

  private same(from: string, to: string): Promise<boolean> {
    return this.disk.sameFile({ from, to });
  }
}
