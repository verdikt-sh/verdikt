import { Injectable } from "@nestjs/common";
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
  ) {}

  public async trusted(): Promise<TrustedReposResponseDto> {
    const [repos, roots] = await Promise.all([
      this.repos.connected(),
      this.trust.trusted(),
    ]);
    const scripts = new Map(
      roots.map(({ root, scripts: names }) => [root, names]),
    );
    const listed = repos.map((repo): TrustedRepoResponseDto => ({
      repoId: repo.id,
      name: repo.name,
      scripts: (scripts.get(repo.root) ?? [])
        .filter(isScriptName)
        .map((script) => ({
          script,
          file: this.interpreters.pathOf(script),
        })),
    }));
    return {
      repos: listed.filter((repo) => repo.scripts.length > 0),
      portRangeSize: this.ports.rangeSize(),
    };
  }

  public async revoke(repoId: string): Promise<void> {
    const repo = await this.repos.get(repoId);
    await this.trust.revoke(repo.root);
  }
}
