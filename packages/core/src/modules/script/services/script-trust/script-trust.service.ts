import { Injectable } from "@nestjs/common";
import { McpServerService } from "@repo/core/modules/mcp-server/mcp-server.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import type {
  TrustedRepoResponseDto,
  TrustedReposResponseDto,
} from "@repo/core/modules/script/mappers/trusted-repos.response.dto";
import { isScriptName } from "@repo/core/modules/script/script.config";
import { TrustService } from "@repo/core/modules/trust/trust.service";

@Injectable()
export class ScriptTrustService {
  public constructor(
    private readonly repos: RepoService,
    private readonly ports: PortService,
    private readonly trust: TrustService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly servers: McpServerService,
  ) {}

  public async trusted(): Promise<TrustedReposResponseDto> {
    const [repos, roots] = await Promise.all([
      this.repos.connected(),
      this.trust.trusted(),
    ]);
    const trusted = new Map(roots.map(({ root, scripts }) => [root, scripts]));
    const listed = repos.flatMap(({ id, name, root }) => {
      const names = (trusted.get(root) ?? []).filter(this.isOfRepo);
      return names.length === 0
        ? []
        : [{ repoId: id, name, ...this.byKind(names) }];
    });
    return {
      repos: listed,
      personalMcpServers: (trusted.get(this.servers.personalRoot()) ?? [])
        .filter(this.isPersonal)
        .toSorted(),
      portRangeSize: this.ports.rangeSize(),
    };
  }

  private readonly isPersonal = (script: string): boolean =>
    this.servers.isPersonalServer(script);

  private readonly isOfRepo = (script: string): boolean =>
    !this.isPersonal(script);

  private byKind(
    names: readonly string[],
  ): Omit<TrustedRepoResponseDto, "repoId" | "name"> {
    const isServer = (name: string): boolean =>
      this.servers.isProjectServer(name);
    const others = names.filter((name) => !isScriptName(name)).toSorted();
    return {
      scripts: names
        .filter(isScriptName)
        .map((script) => ({ script, file: this.interpreters.pathOf(script) })),
      flowScripts: others.filter((name) => !isServer(name)),
      mcpServers: others.filter(isServer),
    };
  }

  public async revoke(repoId: string | null): Promise<void> {
    if (repoId === null) {
      await this.trust.revoke(this.servers.personalRoot(), this.isPersonal);
      return;
    }
    const { root } = await this.repos.get(repoId);
    await this.trust.revoke(root, this.isOfRepo);
  }
}
