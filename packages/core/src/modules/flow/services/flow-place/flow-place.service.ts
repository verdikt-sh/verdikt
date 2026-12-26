import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOWS_FOLDER,
  ORGANISATION_FLOWS_FOLDER,
  PERSONAL_FLOWS_SHOWN,
  PERSONAL_LABEL,
  PROJECT_FLOWS_SHOWN,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { FlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowGroupResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import type { FlowWatchTarget } from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type McpDeclarations,
  McpServerService,
  NO_MCP_SERVERS,
  ORGANISATION_MCP_FILE,
  PROJECT_MCP_FILE,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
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
  level: FlowLevel;
  repoPath: string | null;
  label: string;
  folder: string;
  heading: string;
  shown: string;
  skills: Skill[];
  servers: McpDeclarations;
  plugin: PlacePlugin | null;
  base: RepoBase | null;
  uncommitted: boolean;
}

export interface RepoStart {
  repo: RepoView;
  startRef: string | null;
}

interface PlacePlugin {
  namespace: string;
  repository: string;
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
    private readonly plugins: OrganisationPluginService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async watchTargetsOf(place: Place): Promise<FlowWatchTarget[]> {
    const { level, folder } = place;
    const flows: FlowWatchTarget = { folder, files: "flows" };
    if (level === "personal") {
      return [flows];
    }
    const servers: FlowWatchTarget = {
      folder: dirname(folder),
      files: [
        basename(
          level === "project" ? PROJECT_MCP_FILE : ORGANISATION_MCP_FILE,
        ),
      ],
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
        { level: "organisation" },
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
      { level: "organisation" },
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
    const [plugin, organisation, personal, organisationServers, read] =
      await Promise.all([
        this.plugins.currentFolder(),
        this.skills.organisation(),
        this.skills.personal(),
        this.mcp.organisation(),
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
      skills: this.skills.unique([...(byRepo[index] ?? []), ...organisation]),
      servers: this.mcp.merged([
        organisationServers,
        serversByRepo[index] ?? NO_MCP_SERVERS,
      ]),
      plugin: null,
      base: bases[index] ?? null,
      uncommitted: read[index]?.uncommitted ?? true,
    }));
    const organisationPlace: Place[] =
      plugin === null
        ? []
        : [
            {
              level: "organisation",
              repoPath: null,
              label: plugin.organisation,
              folder: join(plugin.path, ORGANISATION_FLOWS_FOLDER),
              heading: plugin.repository,
              shown: `${ORGANISATION_FLOWS_FOLDER}/`,
              skills: this.skills.unique(organisation),
              servers: organisationServers,
              plugin: {
                namespace: plugin.namespace,
                repository: plugin.repository,
              },
              base: null,
              uncommitted: true,
            },
          ];
    return [
      ...organisationPlace,
      ...projects,
      {
        level: "personal",
        repoPath: null,
        label: PERSONAL_LABEL,
        folder: join(this.disk.home(), FLOWS_FOLDER),
        heading: PERSONAL_FLOWS_SHOWN,
        shown: PERSONAL_FLOWS_SHOWN,
        skills: this.skills.unique([
          ...byRepo.flat(),
          ...organisation,
          ...personal,
        ]),
        servers: this.mcp.merged([organisationServers, ...serversByRepo]),
        plugin: null,
        base: null,
        uncommitted: true,
      },
    ];
  }
}
