import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { lineCount } from "@repo/core/libs/text/line-count";
import { GitService } from "@repo/core/modules/git/git.service";
import {
  AGENT_FILE_MAX_BYTES,
  AGENT_FILES,
} from "@repo/core/modules/repo/domain/agent-file/agent-file.catalog";
import { ListAgentFilesQuery } from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.query";
import type {
  AgentFileResponse,
  ListAgentFilesResponseDto,
} from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.response.dto";
import { RepoService } from "@repo/core/modules/repo/repo.service";

@QueryHandler(ListAgentFilesQuery)
@Injectable()
export class ListAgentFilesQueryHandler implements IQueryHandler<ListAgentFilesQuery> {
  public constructor(
    private readonly repos: RepoService,
    private readonly git: GitService,
  ) {}

  public async execute({
    props,
  }: ListAgentFilesQuery): Promise<ListAgentFilesResponseDto> {
    const { root } = await this.repos.get(props.repoId);
    const commit =
      (await this.git.baseRef(root))?.commit ?? (await this.git.head(root));
    if (commit === null) {
      return { files: [] };
    }
    const read = await Promise.all(
      AGENT_FILES.map(async (path): Promise<AgentFileResponse | null> => {
        const blob = await this.git.treeFile({
          root,
          commit,
          path,
          maxBytes: AGENT_FILE_MAX_BYTES,
        });
        return blob?.mode === "file" && blob.bytes !== null
          ? { path, lines: lineCount(new TextDecoder().decode(blob.bytes)) }
          : null;
      }),
    );
    return { files: read.filter((file) => file !== null) };
  }
}
