import { Inject, Injectable } from "@nestjs/common";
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
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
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
    if (atBase === null || input.repoPath === null) {
      return {
        flows: this.resolution.inFolder({
          ...sources,
          files: workingTree,
          skills,
        }),
        base: null,
      };
    }
    const local = await this.skills.projectAt({
      root: input.repoPath,
      commit: null,
    });
    return {
      flows: this.resolution.atBase({
        ...sources,
        base: { files: atBase.files, skills },
        workingTree: {
          files: workingTree,
          skills: local.map((skill) => skill.name),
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
