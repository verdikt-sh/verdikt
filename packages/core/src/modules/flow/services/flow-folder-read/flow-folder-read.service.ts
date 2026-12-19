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
  LocalFileChange,
  LocalFlow,
  ScriptPresence,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FlowResolutionDomainService,
  type ScriptPresences,
  scriptPathsOf,
} from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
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
  locals: ReadonlyMap<string, LocalFlow>;
}

type ScriptChanges = ReadonlyMap<string, LocalFileChange["change"]>;

const NO_LOCALS: ReadonlyMap<string, LocalFlow> = new Map();

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

export interface FlowFolder {
  level: FlowLevel;
  repoPath: string | null;
  namespace: string | null;
  folder: string;
  skills: Skill[];
  base: RepoBase | null;
}

interface FlowSkillsInput {
  repoPath: string | null;
  skills: Skill[];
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
        }),
        base: null,
        locals: NO_LOCALS,
      };
    }
    const at = { root: input.repoPath, commit: atBase.base.commit };
    const [local, inBase, changedScripts] = await Promise.all([
      this.skills.projectAt({ root: input.repoPath, commit: null }),
      this.scriptsAtBase(at, atBase.files),
      this.changedScripts({
        input,
        at,
        files: [...atBase.files, ...workingTree],
      }),
    ]);
    const { flows, locals } = this.resolution.atBase({
      ...sources,
      base: { files: atBase.files, skills, scripts: inBase },
      workingTree: {
        files: workingTree,
        skills: local.map((skill) => skill.name),
        scripts: inWorkingTree,
      },
      changedScripts,
    });
    return { flows, base: atBase.base, locals };
  }

  public async skillsOf({
    repoPath,
    skills,
    flow,
  }: FlowSkillsInput): Promise<Skill[]> {
    if (!flow.draft || repoPath === null) {
      return skills;
    }
    return this.skills.unique([
      ...skills,
      ...(await this.skills.projectAt({ root: repoPath, commit: null })),
    ]);
  }

  private async scriptsOnDisk(
    input: FlowFolder,
    files: readonly FlowFile[],
  ): Promise<ScriptPresences> {
    const place = flowDirOf(input);
    return new Map(
      await Promise.all(
        scriptPathsOf(files).map(
          async (path): Promise<[string, ScriptPresence]> => [
            path,
            (await this.disk.scriptAt({ place, path })).kind,
          ],
        ),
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
        files.flatMap((file) => this.copies.scriptsRunBy(file.definition)),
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

  private async scriptsAtBase(
    at: { root: string; commit: string },
    files: readonly FlowFile[],
  ): Promise<ScriptPresences> {
    return new Map(
      await Promise.all(
        scriptPathsOf(files).map(
          async (path): Promise<[string, ScriptPresence]> => {
            const blob = await this.repos.baseFile({
              ...at,
              path,
              maxBytes: SCRIPT_MAX_BYTES,
            });
            return [path, blob === null ? "missing" : blob.mode];
          },
        ),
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
