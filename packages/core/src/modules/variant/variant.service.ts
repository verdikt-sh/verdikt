import { Injectable } from "@nestjs/common";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { VariantPlaceDomainService } from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import {
  VariantArtifactsService,
  type VariantFolderInput,
} from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";

export interface VariantTaskRefsInput {
  root: string;
  taskId: string;
}

@Injectable()
export class VariantService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly places: VariantPlaceDomainService,
    private readonly git: GitService,
    private readonly artifacts: VariantArtifactsService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "variant" });
  }

  public async dropTaskRefs({
    root,
    taskId,
  }: VariantTaskRefsInput): Promise<void> {
    const dropped = await this.git
      .deleteRefs({ root, prefix: this.places.taskRefs(taskId) })
      .catch(() => false);
    if (!dropped) {
      this.logger.warn("the run refs of a removed worktree stayed", { taskId });
    }
  }

  public artifactsFolderOf(input: VariantFolderInput): string {
    return this.artifacts.folderOf(input);
  }
}
