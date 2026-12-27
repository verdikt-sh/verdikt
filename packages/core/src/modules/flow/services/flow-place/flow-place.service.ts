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
import {
  type OfferedTool,
  ToolService,
} from "@repo/core/modules/tool/tool.service";

export interface Place {
  level: NewFlowLevel;
  repoPath: string | null;
  root: string | null;
  label: string;
  folder: string;
  heading: string;
  shown: string;
  skills: Skill[];
  servers: McpDeclarations;
  tools: OfferedTool[];
  personalTools: OfferedTool[];
  base: RepoBase | null;
  uncommitted: boolean;
  repos: readonly RepoSources[];
}

export interface RepoStart {
  repo: RepoView;
  startRef: string | null;
}

export type RepoReading =
  | { kind: "commit"; base: RepoBase }
  | { kind: "local"; base: RepoBase }
  | { kind: "folder"; root: string };

interface RepoRead {
  repo: RepoView;
  root: string;
  base: RepoBase | null;
  uncommitted: boolean;
  skills: Skill[];
  servers: McpDeclarations;
  tools: OfferedTool[];
}

function projectShelf(root: string, commit: string | null): SkillShelf {
  return { level: "project", root, commit, only: null };
}

@Injectable()
export class FlowPlaceService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly repos: RepoService,
    private readonly skills: SkillService,
    private readonly mcp: McpServerService,
    private readonly tools: ToolService,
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
    { level, root: ownRoot, base }: Place,
    { draft, repo }: { draft: boolean; repo: Place | null },
  ): SkillShelf[] {
    if (level === "personal") {
      const root = repo?.root ?? null;
      return [
        { level: "personal" },
        ...(root === null
          ? []
          : [projectShelf(root, repo?.base?.commit ?? null)]),
      ];
    }
    return [
      ...(ownRoot === null || (!draft && base !== null)
        ? []
        : [projectShelf(ownRoot, null)]),
      ...(ownRoot === null || base === null
        ? []
        : [projectShelf(ownRoot, base.commit)]),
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

  private async atStartOf({ repo, startRef }: RepoStart): Promise<RepoRead> {
    const { root } = repo;
    const base = await this.repos.startAt({ root, ref: startRef });
    const at = { root, commit: base?.commit ?? null };
    const [uncommitted, skills, servers, tools] = await Promise.all([
      this.repos.isUncommittedOffered({ root, ref: startRef }),
      this.skills.projectAt(at),
      this.mcp.projectAt(at),
      this.tools.projectAt(at),
    ]);
    return { repo, root, base, uncommitted, skills, servers, tools };
  }

  private async readAt(repo: RepoView, at: RepoReading): Promise<RepoRead> {
    const root = at.kind === "folder" ? at.root : repo.root;
    const base = at.kind === "folder" ? null : at.base;
    const from = { root, commit: base?.commit ?? null };
    const [skills, servers, tools] = await Promise.all([
      this.skills.projectAt(from),
      this.mcp.projectAt({ ...from, declaredIn: repo.root }),
      this.tools.projectAt(from),
    ]);
    return {
      repo,
      root,
      base,
      uncommitted: at.kind !== "commit",
      skills,
      servers,
      tools,
    };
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
    return this.placesOf(
      await Promise.all(sorted.map((start) => this.atStartOf(start))),
    );
  }

  public async reading(repo: RepoView, at: RepoReading): Promise<Place[]> {
    return this.placesOf([await this.readAt(repo, at)]);
  }

  private async placesOf(read: readonly RepoRead[]): Promise<Place[]> {
    const [personal, personalServers, personalTools] = await Promise.all([
      this.skills.personal(),
      this.mcp.personal(),
      this.tools.personal(),
    ]);
    const projects = read.map(
      ({ repo, root, base, uncommitted, skills, servers, tools }): Place => ({
        level: "project",
        repoPath: repo.root,
        root,
        label: repo.name,
        folder: join(root, FLOWS_FOLDER),
        heading: PROJECT_FLOWS_SHOWN,
        shown: PROJECT_FLOWS_SHOWN,
        skills: this.skills.unique(skills),
        servers: this.mcp.merged([personalServers, servers]),
        tools: this.tools.merged([personalTools, tools]),
        personalTools,
        base,
        uncommitted,
        repos: [],
      }),
    );
    return [
      ...projects,
      {
        level: "personal",
        repoPath: null,
        root: null,
        label: PERSONAL_LABEL,
        folder: join(this.disk.home(), FLOWS_FOLDER),
        heading: PERSONAL_FLOWS_SHOWN,
        shown: PERSONAL_FLOWS_SHOWN,
        skills: this.skills.unique([
          ...read.flatMap(({ skills }) => skills),
          ...personal,
        ]),
        servers: this.mcp.merged([
          personalServers,
          ...read.map(({ servers }) => servers),
        ]),
        tools: this.tools.merged([
          personalTools,
          ...read.map(({ tools }) => tools),
        ]),
        personalTools,
        base: null,
        uncommitted: true,
        repos: projects.flatMap(({ repoPath, label, skills, servers, tools }) =>
          repoPath === null
            ? []
            : [
                {
                  repoPath,
                  label,
                  skills: this.skills.unique([...skills, ...personal]),
                  servers,
                  tools,
                },
              ],
        ),
      },
    ];
  }
}
