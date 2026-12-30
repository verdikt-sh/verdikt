import { Injectable } from "@nestjs/common";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import type { GetToolResponseDto } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import type { ListToolFilesResponseDto } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.response.dto";
import { ToolCatalogService } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import {
  type BesideConversationInput,
  ToolConversationService,
} from "@repo/core/modules/tool/services/tool-conversation/tool-conversation.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class ToolDetailService {
  public constructor(
    private readonly catalog: ToolCatalogService,
    private readonly repos: RepoService,
    private readonly secrets: FlowSecretService,
    private readonly worktrees: WorktreeService,
    private readonly conversations: ToolConversationService,
  ) {}

  public async get(
    input: BesideConversationInput,
  ): Promise<GetToolResponseDto | null> {
    const detail = await this.catalog.get(input);
    if (detail === null) {
      return null;
    }
    const { repoId } = input;
    const { name, level, confirm } = detail;
    const isHeld = await this.conversations.covers(input, {
      root: await this.catalog.rootOf({ repoId, level }),
      tool: { name, header: { secrets: detail.secrets, confirm } },
    });
    const { secrets, envFileUnreadable } = await this.secrets.lookupForTool({
      from: { taskId: null },
      tool: name,
      repoRoot: repoId === null ? null : (await this.repos.get(repoId)).root,
      names: detail.secrets,
    });
    return {
      ...detail,
      trust: isHeld ? "trusted" : detail.trust,
      foundSecrets: secrets,
      envFileUnreadable,
    };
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
