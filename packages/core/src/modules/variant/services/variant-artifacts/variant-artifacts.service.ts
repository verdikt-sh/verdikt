import { Inject, Injectable } from "@nestjs/common";
import type { VariantPlace } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import {
  SET_ASIDE_FOLDERS,
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { VariantDocumentsService } from "@repo/core/modules/variant/services/variant-documents/variant-documents.service";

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
    private readonly documents: VariantDocumentsService,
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
    return [
      ...(await this.writtenBy(step, slug)),
      ...(await this.changedDocumentsOf(step, slug)),
    ];
  }

  public async writtenBy(
    step: VariantStepPlace,
    slug: string,
  ): Promise<VariantArtifactFile[]> {
    const folder = this.places.folderOf(step, slug);
    return (await this.disk.files(folder, SET_ASIDE_FOLDERS)).map((name) => ({
      name,
      path: `${folder}/${name}`,
    }));
  }

  public async changedDocumentsOf(
    step: VariantStepPlace,
    slug: string,
  ): Promise<VariantArtifactFile[]> {
    const documents = this.places.documentsOf(this.places.folderOf(step, slug));
    return (await this.documents.sinceStart(step, documents)).map((name) => ({
      name,
      path: `${documents}/${name}`,
    }));
  }
}
