import { Inject, Injectable } from "@nestjs/common";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import {
  type VariantDirPlace,
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { variantDirIn, variantDocumentsOf } from "@repo/sdk/variant-path";

@Injectable()
export class EarlierVersionService {
  public constructor(
    private readonly flows: FlowService,
    private readonly places: VariantPlaceDomainService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
  ) {}

  public async folderOf(
    step: VariantStepPlace,
    name: string,
  ): Promise<string | null> {
    const folders = await this.flows.variantFolders(step.taskId);
    const kept = folders
      .filter((folder) => folder.kept === "kept")
      .flatMap(({ dir }): VariantDirPlace[] => {
        const place = variantDirIn(dir);
        const found =
          place === null ? null : this.places.dirPlaceOf(step, place);
        return found === null || this.isIn(step, found) ? [] : [found];
      })
      .toReversed();
    for (const place of kept) {
      if (await this.wrote(place, name)) {
        return variantDocumentsOf({ key: place.step.key, slug: place.slug });
      }
    }
    return null;
  }

  private isIn(step: VariantStepPlace, place: VariantDirPlace): boolean {
    return place.step.key === step.key && place.step.folder === step.folder;
  }

  private async wrote(
    { step, slug }: VariantDirPlace,
    name: string,
  ): Promise<boolean> {
    const folder = this.places.folderOf(step, slug);
    const document = `${this.places.documentsOf(folder)}/${name}`;
    const start = `${this.places.documentsOf(this.places.startFolder(step))}/${name}`;
    return (
      (await this.disk.exists(`${folder}/${name}`)) ||
      ((await this.disk.exists(document)) &&
        !(await this.disk.sameFile({ from: document, to: start })))
    );
  }
}
