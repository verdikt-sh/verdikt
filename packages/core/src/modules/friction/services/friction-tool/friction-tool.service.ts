import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  FRICTION_LOG_PORT,
  type FrictionLogPort,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

const PAGE = 1000;

export interface FrictionsOfRepoInput {
  repoId: string;
  since: Date;
  limit: number;
}

@Injectable()
export class FrictionToolService implements OnModuleInit {
  public constructor(
    @Inject(FRICTION_LOG_PORT) private readonly log: FrictionLogPort,
    private readonly repos: RepoService,
    private readonly tools: ToolService,
  ) {}

  public onModuleInit(): void {
    this.tools.tellFrictionsWith(async (asked) => {
      const frictions = await this.latestOf(asked);
      return frictions.map(({ reportedAt, sentence }) => ({
        at: reportedAt,
        sentence,
      }));
    });
  }

  private async latestOf({
    repoId,
    since,
    limit,
  }: FrictionsOfRepoInput): Promise<Friction[]> {
    const repo = await this.repos.get(repoId);
    const remote = await this.repos.remoteOf(repo);
    let latest: Friction[] = [];
    let offset = 0;
    for (;;) {
      const page = await this.log.readFrom(offset, PAGE);
      const found = page.entries.flatMap(({ friction }) =>
        friction !== null &&
        friction.reportedAt >= since &&
        this.isOf(friction, { name: repo.name, remote })
          ? [friction]
          : [],
      );
      latest = [...latest, ...found].slice(-limit);
      if (page.newer || page.entries.length === 0) {
        return latest.toReversed();
      }
      offset = page.end;
    }
  }

  private isOf(
    { repo }: Pick<Friction, "repo">,
    { name, remote }: Friction["repo"],
  ): boolean {
    return repo.remote === null || remote === null
      ? repo.remote === remote && repo.name === name
      : repo.remote === remote;
  }
}
