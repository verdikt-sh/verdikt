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
  ScriptPresence,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  CheckedOutLocalFlow,
  LocalFileChange,
  LocalFlow,
} from "@repo/core/modules/flow/domain/flow/local-flow.types";
import {
  FlowResolutionDomainService,
  type ScriptPresences,
} from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import {
  type McpDeclarations,
  McpServerService,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";
import {
  type Skill,
  SkillService,
} from "@repo/core/modules/skill/skill.service";

export interface FlowsRead {
  flows: Flow[];
  base: RepoBase | null;
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
}

type ScriptChanges = ReadonlyMap<string, LocalFileChange["change"]>;

const NO_LOCALS: ReadonlyMap<string, CheckedOutLocalFlow> = new Map();

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

export interface FlowFolder {
  level: FlowLevel;
  repoPath: string | null;
  namespace: string | null;
  folder: string;
  skills: Skill[];
  servers: McpDeclarations;
  base: RepoBase | null;
}

interface FlowSkillsInput {
  repoPath: string | null;
  skills: Skill[];
  flow: Flow;
}

interface FlowServersInput {
  repoPath: string | null;
  servers: McpDeclarations;
  flow: Flow;
}

function isFlowFileAt(path: string): boolean {
  return !path.includes("/");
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
    private readonly resolution: FlowResolutionDomainService,
    private readonly copies: LocalCopyDomainService,
  ) {}

  public async read(input: FlowFolder): Promise<FlowsRead> {
    const sources = {
      level: input.level,
      repoPath: input.repoPath,
      namespace: input.namespace,
    };
    const skills = input.skills.map((skill) => skill.name);
    const [workingTree, atBase] = await Promise.all([
      this.disk.files(input.folder),
      this.baseFilesOf(input),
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
        }),
        base: null,
        locals: NO_LOCALS,
      };
    }
    const at = { root: input.repoPath, commit: atBase.base.commit };
    const [local, localServers, inBase, changedScripts] = await Promise.all([
      this.skills.projectAt({ root: input.repoPath, commit: null }),
      this.mcp.projectAt({ root: input.repoPath, commit: null }),
      this.scriptsAtBase({ at, files: atBase.files, level: input.level }),
      this.changedScripts({
        input,
        at,
        files: [...atBase.files, ...workingTree],
      }),
    ]);
    const { flows, locals } = this.resolution.atBase({
      ...sources,
      base: {
        files: atBase.files,
        skills,
        scripts: inBase,
        servers: input.servers,
      },
      workingTree: {
        files: workingTree,
        skills: local.map((skill) => skill.name),
        scripts: inWorkingTree,
        servers: this.mcp.merged([input.servers, localServers]),
      },
      changedScripts,
    });
    return {
      flows,
      base: atBase.base,
      locals: await this.checkedOut({ root: input.repoPath, locals }),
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
  }: {
    root: string;
    locals: ReadonlyMap<string, LocalFlow>;
  }): Promise<ReadonlyMap<string, CheckedOutLocalFlow>> {
    if (locals.size === 0) {
      return NO_LOCALS;
    }
    const branch = await this.repos.currentBranch({ root });
    return new Map(
      [...locals].map(([name, local]): [string, CheckedOutLocalFlow] => [
        name,
        { ...local, branch },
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

  private async changedScripts({
    input,
    at,
    files,
  }: {
    input: FlowFolder;
    at: { root: string; commit: string };
    files: readonly FlowFile[];
  }): Promise<ScriptChanges> {
    const place = flowDirOf(input);
    const paths = [
      ...new Set(
        files.flatMap((file) =>
          this.copies.scriptsRunBy(file.definition, input.level),
        ),
      ),
    ];
    const changes = await Promise.all(
      paths.map(
        async (path): Promise<[string, LocalFileChange["change"]][]> => {
          const [onDisk, atBase] = await Promise.all([
            this.disk.readScript({ place, path }),
            this.repos.baseFile({ ...at, path, maxBytes: SCRIPT_MAX_BYTES }),
          ]);
          if (atBase === null) {
            return onDisk.kind === "missing" ? [] : [[path, "new"]];
          }
          if (onDisk.kind === "missing") {
            return [[path, "deleted"]];
          }
          const same =
            onDisk.kind === "file"
              ? atBase.mode === "file" &&
                atBase.bytes !== null &&
                sameBytes(onDisk.bytes, atBase.bytes)
              : onDisk.kind === atBase.mode;
          return same ? [] : [[path, "changed"]];
        },
      ),
    );
    return new Map(changes.flat());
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
            return [path, blob === null ? "missing" : blob.mode];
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
    const read = await this.repos.baseFiles({
      root: repoPath,
      commit: base.commit,
      folder: FLOWS_FOLDER,
      keep: isFlowFileAt,
      maxBytes: FLOW_FILE_MAX_BYTES,
    });
    if (read === null) {
      return null;
    }
    const files = read
      .map(({ path, text }) => this.disk.parsed({ file: path, text }))
      .filter((file) => file !== null);
    return { base, files };
  }
}
