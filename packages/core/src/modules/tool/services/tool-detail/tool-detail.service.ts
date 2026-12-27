import { Injectable } from "@nestjs/common";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import type { GetToolResponseDto } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import type { ListToolFilesResponseDto } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.response.dto";
import {
  ToolCatalogService,
  type ToolRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class ToolDetailService {
  public constructor(
    private readonly catalog: ToolCatalogService,
    private readonly repos: RepoService,
    private readonly secrets: FlowSecretService,
    private readonly worktrees: WorktreeService,
  ) {}

  public async get(ref: ToolRef): Promise<GetToolResponseDto | null> {
    const detail = await this.catalog.get(ref);
    if (detail === null) {
      return null;
    }
    const { repoId } = ref;
    const { secrets, envFileUnreadable } = await this.secrets.lookupForTool({
      tool: detail.name,
      repoRoot: repoId === null ? null : (await this.repos.get(repoId)).root,
      names: detail.secrets,
    });
    return { ...detail, foundSecrets: secrets, envFileUnreadable };
  }

  public async files(repoId: string): Promise<ListToolFilesResponseDto> {
    const { root } = await this.repos.get(repoId);
    const listing = await this.worktrees.listFiles({ repoId, root });
    if (listing === null) {
      throw new Error("the files of the main checkout could not be listed");
    }
    return listing;
  }
}
