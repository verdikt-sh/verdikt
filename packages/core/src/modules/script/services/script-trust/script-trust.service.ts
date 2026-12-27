import { Injectable } from "@nestjs/common";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { McpServerService } from "@repo/core/modules/mcp-server/mcp-server.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import type {
  TrustedRepoResponseDto,
  TrustedReposResponseDto,
} from "@repo/core/modules/script/mappers/trusted-repos.response.dto";
import { isScriptName } from "@repo/core/modules/script/script.config";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

@Injectable()
export class ScriptTrustService {
  public constructor(
    private readonly repos: RepoService,
    private readonly ports: PortService,
    private readonly trust: TrustService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly servers: McpServerService,
    private readonly tools: ToolService,
    private readonly flows: FlowService,
  ) {}

  public async trusted(): Promise<TrustedReposResponseDto> {
    const [repos, roots] = await Promise.all([
      this.repos.connected(),
      this.trust.trusted(),
    ]);
    const trusted = new Map(roots.map(({ root, scripts }) => [root, scripts]));
    const listed = repos.flatMap(({ id, name, root }) => {
      const names = (trusted.get(root) ?? []).filter(this.isOfRepo(root));
      return names.length === 0
        ? []
        : [{ repoId: id, name, ...this.byKind(names) }];
    });
    const personal = trusted.get(this.servers.personalRoot()) ?? [];
    return {
      repos: listed,
      personalFlows: this.flowsIn(personal.filter(this.isPersonal)),
      personalTools: this.toolsIn(personal),
      personalMcpServers: personal
        .filter((script) => this.servers.isPersonalServer(script))
        .toSorted(),
      portRangeSize: this.ports.rangeSize(),
    };
  }

  public async revoke(repoId: string | null): Promise<void> {
    if (repoId === null) {
      const home = this.servers.personalRoot();
      await this.trust.revoke(home, this.isPersonal);
      this.tools.forgetAnswersIn(home);
      return;
    }
    const { root } = await this.repos.get(repoId);
    await this.trust.revoke(root, this.isOfRepo(root));
    if (root !== this.servers.personalRoot()) {
      this.tools.forgetAnswersIn(root);
    }
  }

  private readonly isPersonal = (script: string): boolean =>
    this.servers.isPersonalServer(script) ||
    this.isTool(script) ||
    this.flows.trustedFlowOf(script)?.level === "personal";

  private isOfRepo(root: string): (script: string) => boolean {
    return root === this.servers.personalRoot()
      ? (script) => !this.isPersonal(script)
      : (script) => !this.servers.isPersonalServer(script);
  }

  private isTool(script: string): boolean {
    return this.tools.trustedNameOf(script) !== null;
  }

  private toolsIn(names: readonly string[]): string[] {
    return names
      .map((name) => this.tools.trustedNameOf(name))
      .filter((name) => name !== null)
      .toSorted();
  }

  private flowsIn(names: readonly string[]): string[] {
    return [
      ...new Set(
        names.flatMap((name) => this.flows.trustedFlowOf(name)?.name ?? []),
      ),
    ].toSorted();
  }

  private byKind(
    names: readonly string[],
  ): Omit<TrustedRepoResponseDto, "repoId" | "name"> {
    const isServer = (name: string): boolean =>
      this.servers.isProjectServer(name);
    const others = names
      .filter(
        (name) =>
          !isScriptName(name) &&
          !this.isTool(name) &&
          this.flows.trustedFlowOf(name) === null,
      )
      .toSorted();
    return {
      scripts: names
        .filter(isScriptName)
        .map((script) => ({ script, file: this.interpreters.pathOf(script) })),
      flowScripts: others.filter((name) => !isServer(name)),
      flows: this.flowsIn(names),
      tools: this.toolsIn(names),
      mcpServers: others.filter(isServer),
    };
  }
}
