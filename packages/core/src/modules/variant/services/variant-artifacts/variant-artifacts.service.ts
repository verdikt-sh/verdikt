import { Inject, Injectable } from "@nestjs/common";
import type { VariantPlace } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import {
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";

export interface VariantArtifactFile {
  name: string;
  path: string;
}

export interface VariantFolderInput {
  worktree: string;
  taskId: string;
  place: VariantPlace;
}

export interface VariantFoldersInput {
  worktree: string;
  taskId: string;
  runId: string;
  places: readonly VariantPlace[];
}

@Injectable()
export class VariantArtifactsService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly places: VariantPlaceDomainService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "variant" });
  }

  public folderOf({ worktree, taskId, place }: VariantFolderInput): string {
    return this.places.folderOf(
      this.places.stepOf({ worktree, taskId }, place),
      place.slug,
    );
  }

  public async foldersMade({
    places,
    runId,
    ...task
  }: VariantFoldersInput): Promise<void> {
    for (const place of places) {
      const folder = this.folderOf({ ...task, place });
      if (!(await this.disk.createFolder(folder))) {
        this.logger.warn(
          "the artifacts folder of a variant could not be made",
          {
            runId,
            taskId: task.taskId,
            folder,
          },
        );
      }
    }
  }

  public async artifactsOf(
    step: VariantStepPlace,
    slug: string,
  ): Promise<VariantArtifactFile[]> {
    const folder = this.places.folderOf(step, slug);
    const written = (await this.disk.files(folder)).map((name) => ({
      name,
      path: `${folder}/${name}`,
    }));
    return [...written, ...(await this.changedDocumentsOf(step, slug))];
  }

  public async changedDocumentsOf(
    step: VariantStepPlace,
    slug: string,
  ): Promise<VariantArtifactFile[]> {
    const documents = this.places.documentsOf(this.places.folderOf(step, slug));
    const start = this.places.documentsOf(this.places.startFolder(step));
    const changed: VariantArtifactFile[] = [];
    for (const name of await this.disk.files(documents)) {
      const path = `${documents}/${name}`;
      if (!(await this.disk.sameFile({ from: path, to: `${start}/${name}` }))) {
        changed.push({ name, path });
      }
    }
    return changed;
  }
}
