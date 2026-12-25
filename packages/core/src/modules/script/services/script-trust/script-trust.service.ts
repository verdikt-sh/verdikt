import { Injectable } from "@nestjs/common";
import { PROJECT_MCP_FILE } from "@repo/core/modules/mcp-server/mcp-server.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import type {
  TrustedRepoResponseDto,
  TrustedReposResponseDto,
} from "@repo/core/modules/script/mappers/trusted-repos.response.dto";
import { isScriptName } from "@repo/core/modules/script/script.config";
import { TrustService } from "@repo/core/modules/trust/trust.service";

function isMcpServer(name: string): boolean {
  return name.startsWith(`${PROJECT_MCP_FILE}#`);
}

@Injectable()
export class ScriptTrustService {
  public constructor(
    private readonly repos: RepoService,
    private readonly ports: PortService,
    private readonly trust: TrustService,
    private readonly interpreters: ScriptInterpreterDomainService,
  ) {}

  public async trusted(): Promise<TrustedReposResponseDto> {
    const [repos, roots] = await Promise.all([
      this.repos.connected(),
      this.trust.trusted(),
    ]);
    const trusted = new Map(roots.map(({ root, scripts }) => [root, scripts]));
    const listed = repos.flatMap(({ id, name, root }) => {
      const names = trusted.get(root) ?? [];
      return names.length === 0
        ? []
        : [{ repoId: id, name, ...this.sorted(names) }];
    });
    return {
      repos: listed,
      portRangeSize: this.ports.rangeSize(),
    };
  }

  private sorted(
    names: readonly string[],
  ): Omit<TrustedRepoResponseDto, "repoId" | "name"> {
    const others = names.filter((name) => !isScriptName(name)).toSorted();
    return {
      scripts: names
        .filter(isScriptName)
        .map((script) => ({ script, file: this.interpreters.pathOf(script) })),
      flowScripts: others.filter((name) => !isMcpServer(name)),
      mcpServers: others.filter(isMcpServer),
    };
  }

  public async revoke(repoId: string): Promise<void> {
    const repo = await this.repos.get(repoId);
    await this.trust.revoke(repo.root);
  }
}
