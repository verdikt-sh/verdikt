import { Injectable } from "@nestjs/common";
import {
  VariantArtifactsService,
  type VariantFolderInput,
} from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import {
  type VariantDocument,
  VariantFolderDocumentService,
} from "@repo/core/modules/variant/services/variant-folder-document/variant-folder-document.service";
import type { TaskFileDeletion } from "@repo/core/modules/worktree/worktree.service";

export type { VariantDocument };

@Injectable()
export class VariantService {
  public constructor(
    private readonly artifacts: VariantArtifactsService,
    private readonly folderDocuments: VariantFolderDocumentService,
  ) {}

  public artifactsFolderOf(input: VariantFolderInput): string {
    return this.artifacts.folderOf(input);
  }

  public variantDocuments(taskId: string): Promise<VariantDocument[]> {
    return this.folderDocuments.of(taskId);
  }

  public deletableAmong(
    taskId: string,
    paths: readonly string[],
  ): Promise<ReadonlySet<string>> {
    return this.folderDocuments.deletableAmong(taskId, paths);
  }

  public deleteDocuments(
    taskId: string,
    paths: readonly string[],
  ): Promise<TaskFileDeletion[]> {
    return this.folderDocuments.delete(taskId, paths);
  }
}
