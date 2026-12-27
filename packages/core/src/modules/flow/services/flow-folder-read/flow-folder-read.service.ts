import { dirname } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import {
  FLOW_DISK_PORT,
  FLOW_FILE_MAX_BYTES,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowFile,
  FlowLevel,
  NewFlowLevel,
  ScriptPresence,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  CheckedOutLocalFlow,
  LocalFlow,
} from "@repo/core/modules/flow/domain/flow/local-flow.types";
import {
  FlowResolutionDomainService,
  type ScriptPresences,
} from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { FlowLocalFilesService } from "@repo/core/modules/flow/services/flow-local-files/flow-local-files.service";
import {
  type McpDeclarations,
  McpServerService,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";
import {
  type ChangedSkills,
  type Skill,
  SkillService,
} from "@repo/core/modules/skill/skill.service";
import {
  type OfferedTool,
  ToolService,
} from "@repo/core/modules/tool/tool.service";

export interface RepoSources {
  repoPath: string;
  label: string;
  skills: Skill[];
  servers: McpDeclarations;
  tools: OfferedTool[];
}

export interface FlowsInRepo {
  repoPath: string;
  label: string;
  flows: Flow[];
}

export interface FlowsRead {
  flows: Flow[];
  base: RepoBase | null;
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
  deleted: ReadonlySet<string>;
  skillFolders: readonly string[];
  byRepo: readonly FlowsInRepo[];
  localTools: OfferedTool[];
}

interface NamesBefore {
  deleted: ReadonlySet<string>;
  outdated: ReadonlySet<string>;
}

const NO_LOCALS: ReadonlyMap<string, CheckedOutLocalFlow> = new Map();

function presenceOf(mode: ScriptPresence | "unread" | null): ScriptPresence {
  if (mode === null) {
    return "missing";
  }
  return mode === "unread" ? "other" : mode;
}

export interface FlowFolder {
  level: NewFlowLevel;
  repoPath: string | null;
  folder: string;
  skills: Skill[];
  servers: McpDeclarations;
  tools: OfferedTool[];
  personalTools: OfferedTool[];
  base: RepoBase | null;
  uncommitted: boolean;
  repos: readonly RepoSources[];
}

interface FlowSkillsInput {
  repoPath: string | null;
  skills: Skill[];
  flow: Flow;
}

interface FlowToolsInput {
  tools: OfferedTool[];
  localTools: OfferedTool[];
  flow: Pick<Flow, "draft">;
}

interface FlowServersInput {
  repoPath: string | null;
  servers: McpDeclarations;
  flow: Flow;
}

function isFlowFileAt(path: string): boolean {
  return !path.includes("/");
}

function nameOf({ name }: FlowFile): string {
  return name;
}

export function flowDirOf({
  level,
  folder,
}: Pick<FlowFolder, "level" | "folder">): string {
  return level === "project" ? dirname(dirname(folder)) : dirname(folder);
}

@Injectable()
export class FlowFolderReadService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly repos: RepoService,
    private readonly skills: SkillService,
    private readonly mcp: McpServerService,
    private readonly tools: ToolService,
    private readonly resolution: FlowResolutionDomainService,
    private readonly copies: LocalCopyDomainService,
    private readonly localFiles: FlowLocalFilesService,
  ) {}

  public async read(input: FlowFolder): Promise<FlowsRead> {
    const sources = {
      level: input.level,
      repoPath: input.repoPath,
    };
    if (!input.uncommitted && input.base !== null && input.repoPath !== null) {
      return this.committedAt(input, {
        root: input.repoPath,
        base: input.base,
      });
    }
    const skills = input.skills.map((skill) => skill.name);
    const [workingTree, atBase, localTools] = await Promise.all([
      this.disk.files(input.folder),
      this.baseFilesOf(input),
      this.localToolsOf(input),
    ]);
    const inWorkingTree = await this.scriptsOnDisk(input, workingTree);
    if (atBase === null || input.repoPath === null) {
      return {
        flows: this.resolution.inFolder({
          ...sources,
          files: workingTree,
          skills,
          scripts: inWorkingTree,
          servers: input.servers,
          tools: input.tools,
        }),
        base: null,
        locals: NO_LOCALS,
        deleted: new Set(),
        skillFolders: [],
        localTools,
        byRepo: input.repos.map(({ repoPath, label, ...offered }) => ({
          repoPath,
          label,
          flows: this.resolution.inFolder({
            ...sources,
            files: workingTree,
            skills: offered.skills.map((skill) => skill.name),
            scripts: inWorkingTree,
            servers: offered.servers,
            tools: offered.tools,
          }),
        })),
      };
    }
    const at = { root: input.repoPath, commit: atBase.base.commit };
    const files = [...atBase.files, ...workingTree];
    const tools = this.changedTools(input.tools, localTools);
    const [local, localServers, inBase, changedScripts, skillsRun] =
      await Promise.all([
        this.skills.projectAt({ root: input.repoPath, commit: null }),
        this.mcp.projectAt({ root: input.repoPath, commit: null }),
        this.scriptsAtBase({ at, files: atBase.files, level: input.level }),
        this.localFiles.changedScripts({
          place: flowDirOf(input),
          commit: at.commit,
          paths: files.flatMap(({ definition }) => [
            ...this.copies.scriptsRunBy(definition, input.level),
            ...this.copies.toolFilesRunBy(definition, tools),
          ]),
        }),
        this.changedSkills({ at, files, offered: skills }),
      ]);
    const { flows, locals: found } = this.resolution.atBase({
      ...sources,
      base: {
        files: atBase.files,
        skills,
        scripts: inBase,
        servers: input.servers,
        tools: input.tools,
      },
      workingTree: {
        files: workingTree,
        skills: local.map((skill) => skill.name),
        scripts: inWorkingTree,
        servers: this.mcp.merged([input.servers, localServers]),
        tools: localTools,
      },
      changedScripts,
      changedSkills: skillsRun.changes,
    });
    const [{ deleted, outdated }, locals] = await Promise.all([
      this.namesBefore({ root: input.repoPath, ...atBase, workingTree }),
      this.localFiles.settled({
        root: input.repoPath,
        base: atBase.base,
        locals: found,
        onlyLocal: new Set(
          flows.filter((flow) => flow.draft).map((flow) => flow.ref.name),
        ),
      }),
    ]);
    return {
      flows,
      base: atBase.base,
      locals: await this.checkedOut({ root: input.repoPath, locals, outdated }),
      deleted,
      skillFolders: skillsRun.folders,
      byRepo: [],
      localTools,
    };
  }

  private async committedAt(
    { level, repoPath, skills, servers, tools }: FlowFolder,
    { root, base }: { root: string; base: RepoBase },
  ): Promise<FlowsRead> {
    const at = { root, commit: base.commit };
    const files = await this.filesAt(at);
    if (files === null) {
      throw new Error("the flows of a branch could not be read");
    }
    return {
      flows: this.resolution.inFolder({
        level,
        repoPath,
        files,
        skills: skills.map(({ name }) => name),
        scripts: await this.scriptsAtBase({ at, files, level }),
        servers,
        tools,
      }),
      base,
      locals: NO_LOCALS,
      deleted: new Set(),
      skillFolders: [],
      byRepo: [],
      localTools: tools,
    };
  }

  private async changedSkills({
    at,
    files,
    offered,
  }: {
    at: { root: string; commit: string };
    files: readonly FlowFile[];
    offered: readonly string[];
  }): Promise<ChangedSkills> {
    const definitions = files.map((file) => file.definition);
    const named = definitions.flatMap((each) => this.copies.skillsRunBy(each));
    if (!definitions.some((each) => this.copies.mayRunAnySkill(each))) {
      return this.skills.changedIn({ ...at, names: named });
    }
    const here = await this.skills.projectAt({ root: at.root, commit: null });
    return this.skills.changedIn({
      ...at,
      names: [...named, ...offered, ...here.map(({ name }) => name)],
    });
  }

  private async namesBefore({
    root,
    base,
    files,
    workingTree,
  }: {
    root: string;
    base: RepoBase;
    files: readonly FlowFile[];
    workingTree: readonly FlowFile[];
  }): Promise<NamesBefore> {
    const shared = new Set(files.map(nameOf));
    const here = new Set(workingTree.map(nameOf));
    const missing = [...shared].filter((name) => !here.has(name));
    const only = [...here].filter((name) => !shared.has(name));
    if (missing.length === 0 && only.length === 0) {
      return { deleted: new Set(), outdated: new Set() };
    }
    const { head, fork } = await this.repos.forkOf({ root, base });
    const [atHead, atFork] = await Promise.all(
      [head, fork].map(async (commit) => {
        const found =
          commit === null ? null : await this.filesAt({ root, commit });
        return new Set((found ?? []).map(nameOf));
      }),
    );
    return {
      deleted: new Set(
        missing.filter((name) => atHead?.has(name) || atFork?.has(name)),
      ),
      outdated: new Set(only.filter((name) => atFork?.has(name))),
    };
  }

  public async skillsOf({
    repoPath,
    skills,
    flow,
  }: FlowSkillsInput): Promise<Skill[]> {
    return flow.draft ? this.workingTreeSkillsOf({ repoPath, skills }) : skills;
  }

  public async workingTreeSkillsOf({
    repoPath,
    skills,
  }: Omit<FlowSkillsInput, "flow">): Promise<Skill[]> {
    if (repoPath === null) {
      return skills;
    }
    return this.skills.unique([
      ...skills,
      ...(await this.skills.projectAt({ root: repoPath, commit: null })),
    ]);
  }

  public toolsOf({ tools, localTools, flow }: FlowToolsInput): OfferedTool[] {
    return flow.draft ? localTools : tools;
  }

  private changedTools(
    atBase: readonly OfferedTool[],
    inFolder: readonly OfferedTool[],
  ): OfferedTool[] {
    const before = atBase.filter(({ level }) => level === "project");
    const after = inFolder.filter(({ level }) => level === "project");
    const changed = this.tools.changedBetween(before, after);
    return [...before, ...after].filter(({ name }) => changed.has(name));
  }

  private async localToolsOf({
    base,
    repoPath,
    tools,
    personalTools,
  }: FlowFolder): Promise<OfferedTool[]> {
    return base === null || repoPath === null
      ? tools
      : this.tools.merged([
          personalTools,
          await this.tools.projectAt({ root: repoPath, commit: null }),
        ]);
  }

  public async serversOf({
    repoPath,
    servers,
    flow,
  }: FlowServersInput): Promise<McpDeclarations> {
    if (!flow.draft || repoPath === null) {
      return servers;
    }
    return this.mcp.merged([
      servers,
      await this.mcp.projectAt({ root: repoPath, commit: null }),
    ]);
  }

  private async checkedOut({
    root,
    locals,
    outdated,
  }: {
    root: string;
    locals: ReadonlyMap<string, LocalFlow>;
    outdated: ReadonlySet<string>;
  }): Promise<ReadonlyMap<string, CheckedOutLocalFlow>> {
    if (locals.size === 0) {
      return NO_LOCALS;
    }
    const branch = await this.repos.currentBranch({ root });
    return new Map(
      [...locals].map(([name, local]): [string, CheckedOutLocalFlow] => [
        name,
        { ...local, branch, outdated: outdated.has(name) },
      ]),
    );
  }

  private async scriptsOnDisk(
    input: FlowFolder,
    files: readonly FlowFile[],
  ): Promise<ScriptPresences> {
    const place = flowDirOf(input);
    return new Map(
      await Promise.all(
        this.resolution
          .scriptPathsOf(files, input.level)
          .map(async (path): Promise<[string, ScriptPresence]> => [
            path,
            (await this.disk.scriptAt({ place, path })).kind,
          ]),
      ),
    );
  }

  private async scriptsAtBase({
    at,
    files,
    level,
  }: {
    at: { root: string; commit: string };
    files: readonly FlowFile[];
    level: FlowLevel;
  }): Promise<ScriptPresences> {
    return new Map(
      await Promise.all(
        this.resolution
          .scriptPathsOf(files, level)
          .map(async (path): Promise<[string, ScriptPresence]> => {
            const blob = await this.repos.baseFile({
              ...at,
              path,
              maxBytes: SCRIPT_MAX_BYTES,
            });
            return [path, presenceOf(blob?.mode ?? null)];
          }),
      ),
    );
  }

  private async baseFilesOf({
    base,
    repoPath,
  }: FlowFolder): Promise<{ base: RepoBase; files: FlowFile[] } | null> {
    if (base === null || repoPath === null) {
      return null;
    }
    const files = await this.filesAt({ root: repoPath, commit: base.commit });
    return files === null ? null : { base, files };
  }

  public async filesAt(at: {
    root: string;
    commit: string;
  }): Promise<FlowFile[] | null> {
    const read = await this.repos.baseFiles({
      ...at,
      folder: FLOWS_FOLDER,
      keep: isFlowFileAt,
      maxBytes: FLOW_FILE_MAX_BYTES,
    });
    return (
      read
        ?.map(({ path, text }) => this.disk.parsed({ file: path, text }))
        .filter((file) => file !== null) ?? null
    );
  }
}
