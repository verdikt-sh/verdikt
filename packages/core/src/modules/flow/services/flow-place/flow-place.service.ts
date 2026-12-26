import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOWS_FOLDER,
  PERSONAL_FLOWS_SHOWN,
  PERSONAL_LABEL,
  PROJECT_FLOWS_SHOWN,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowGroupResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import type { RepoSources } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import type { FlowWatchTarget } from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type McpDeclarations,
  McpServerService,
  NO_MCP_SERVERS,
  PROJECT_MCP_FILE,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import { BranchGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import {
  type RepoBase,
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import {
  type Skill,
  SkillService,
  type SkillShelf,
} from "@repo/core/modules/skill/skill.service";

export interface Place {
  level: NewFlowLevel;
  repoPath: string | null;
  label: string;
  folder: string;
  heading: string;
  shown: string;
  skills: Skill[];
  servers: McpDeclarations;
  base: RepoBase | null;
  uncommitted: boolean;
  repos: readonly RepoSources[];
}

export interface RepoStart {
  repo: RepoView;
  startRef: string | null;
}

function projectShelf(root: string, commit: string | null): SkillShelf {
  return { level: "project", root, commit };
}

@Injectable()
export class FlowPlaceService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly repos: RepoService,
    private readonly skills: SkillService,
    private readonly mcp: McpServerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async watchTargetsOf(place: Place): Promise<FlowWatchTarget[]> {
    const { folder } = place;
    const flows: FlowWatchTarget = { folder, files: "flows" };
    const servers: FlowWatchTarget = {
      folder: dirname(folder),
      files: [basename(PROJECT_MCP_FILE)],
    };
    return [flows, servers, ...(await this.refTargetsOf(place))];
  }

  public shelvesOf(
    { level, repoPath, base }: Place,
    { draft, repo }: { draft: boolean; repo: Place | null },
  ): SkillShelf[] {
    if (level === "personal") {
      const root = repo?.repoPath ?? null;
      return [
        { level: "personal" },
        ...(root === null
          ? []
          : [projectShelf(root, repo?.base?.commit ?? null)]),
      ];
    }
    return [
      ...(repoPath === null || (!draft && base !== null)
        ? []
        : [projectShelf(repoPath, null)]),
      ...(repoPath === null || base === null
        ? []
        : [projectShelf(repoPath, base.commit)]),
    ];
  }

  private async refTargetsOf({
    repoPath,
    base,
  }: Place): Promise<FlowWatchTarget[]> {
    if (repoPath === null) {
      return [];
    }
    if (base !== null) {
      return [
        { folder: dirname(base.refFile), files: [basename(base.refFile)] },
      ];
    }
    const folder = await this.repos.remoteRefsFolder({ root: repoPath });
    return folder === null ? [] : [{ folder, files: "any" }];
  }

  private async atStartOf({ repo: { root }, startRef }: RepoStart): Promise<{
    base: RepoBase | null;
    uncommitted: boolean;
    skills: Skill[];
    servers: McpDeclarations;
  }> {
    const base = await this.repos.startAt({ root, ref: startRef });
    const at = { root, commit: base?.commit ?? null };
    const [uncommitted, skills, servers] = await Promise.all([
      this.repos.isUncommittedOffered({ root, ref: startRef }),
      this.skills.projectAt(at),
      this.mcp.projectAt(at),
    ]);
    return { base, uncommitted, skills, servers };
  }

  public async groupWithoutFlowsOf({
    level,
    repoPath,
    label,
    heading,
    base,
  }: Place): Promise<Omit<FlowGroupResponseDto, "flows">> {
    return {
      kind: level,
      repoPath,
      label,
      path: heading,
      baseRefMissing:
        base === null &&
        repoPath !== null &&
        (await this.repos.isBaseMissing({ root: repoPath })),
    };
  }

  public async all(): Promise<Place[]> {
    return this.ofRepos(await this.repos.connected());
  }

  public async chosen(): Promise<Place[]> {
    const starts = (await this.repos.connected()).flatMap((repo) =>
      repo.startRef === null ? [] : [{ repo, startRef: repo.startRef }],
    );
    const places = await Promise.all(
      starts.map((start) =>
        this.startingAt([start]).catch((error: unknown): Place[] => {
          if (!(error instanceof BranchGoneException)) {
            this.logger.warn("the flows of a start branch could not be read", {
              err: error,
            });
          }
          return [];
        }),
      ),
    );
    return places.flat().filter(({ level }) => level === "project");
  }

  public ofRepos(listed: readonly RepoView[]): Promise<Place[]> {
    return this.startingAt(listed.map((repo) => ({ repo, startRef: null })));
  }

  public async startingAt(starts: readonly RepoStart[]): Promise<Place[]> {
    const sorted = starts.toSorted((a, b) =>
      a.repo.name.localeCompare(b.repo.name, "en"),
    );
    const repos = sorted.map(({ repo }) => repo);
    const [personal, personalServers, read] = await Promise.all([
      this.skills.personal(),
      this.mcp.personal(),
      Promise.all(sorted.map((start) => this.atStartOf(start))),
    ]);
    const bases = read.map(({ base }) => base);
    const byRepo = read.map(({ skills }) => skills);
    const serversByRepo = read.map(({ servers }) => servers);
    const projects = repos.map((repo, index): Place => ({
      level: "project",
      repoPath: repo.root,
      label: repo.name,
      folder: join(repo.root, FLOWS_FOLDER),
      heading: PROJECT_FLOWS_SHOWN,
      shown: PROJECT_FLOWS_SHOWN,
      skills: this.skills.unique(byRepo[index] ?? []),
      servers: this.mcp.merged([
        personalServers,
        serversByRepo[index] ?? NO_MCP_SERVERS,
      ]),
      base: bases[index] ?? null,
      uncommitted: read[index]?.uncommitted ?? true,
      repos: [],
    }));
    return [
      ...projects,
      {
        level: "personal",
        repoPath: null,
        label: PERSONAL_LABEL,
        folder: join(this.disk.home(), FLOWS_FOLDER),
        heading: PERSONAL_FLOWS_SHOWN,
        shown: PERSONAL_FLOWS_SHOWN,
        skills: this.skills.unique([...byRepo.flat(), ...personal]),
        servers: this.mcp.merged([personalServers, ...serversByRepo]),
        base: null,
        uncommitted: true,
        repos: projects.flatMap(({ repoPath, label, skills, servers }) =>
          repoPath === null
            ? []
            : [
                {
                  repoPath,
                  label,
                  skills: this.skills.unique([...skills, ...personal]),
                  servers,
                },
              ],
        ),
      },
    ];
  }
}
