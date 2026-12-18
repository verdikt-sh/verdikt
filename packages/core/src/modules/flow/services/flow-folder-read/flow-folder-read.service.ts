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
import {
  FlowResolutionDomainService,
  type ScriptPresences,
  scriptPathsOf,
} from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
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
      };
    }
    const [local, inBase] = await Promise.all([
      this.skills.projectAt({ root: input.repoPath, commit: null }),
      this.scriptsAtBase(
        { root: input.repoPath, commit: atBase.base.commit },
        atBase.files,
      ),
    ]);
    return {
      flows: this.resolution.atBase({
        ...sources,
        base: { files: atBase.files, skills, scripts: inBase },
        workingTree: {
          files: workingTree,
          skills: local.map((skill) => skill.name),
          scripts: inWorkingTree,
        },
      }),
      base: atBase.base,
    };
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
