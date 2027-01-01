import { isAbsolute, join, relative } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  AgentProviderService,
  PROJECT_SKILLS_FOLDER,
  SKILL_FILES_AGENT,
  type SkillFolderOptions,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  RepoService,
  type RepoStartInput,
} from "@repo/core/modules/repo/repo.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  SKILL_DISK_PORT,
  SKILL_FILE_MAX_BYTES,
  type SkillDiskPort,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import type { SkillFile } from "@repo/core/modules/skill/domain/skill/skill.types";

export const SKILLS_FOLDER = "skills";
export const SKILL_FILE = "SKILL.md";

export interface ProjectSkillsInput {
  root: string;
  commit: string | null;
}

function isSkillFile(path: string): boolean {
  const parts = path.split("/");
  return parts.length === 2 && parts[0] !== "" && parts[1] === SKILL_FILE;
}

@Injectable()
export class SkillFilesService {
  public constructor(
    @Inject(SKILL_DISK_PORT) private readonly disk: SkillDiskPort,
    private readonly repos: RepoService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly agents: AgentProviderService,
  ) {}

  public async configFolder(): Promise<string> {
    await this.shellEnvironment.whenUsable();
    return this.shellEnvironment.claudeCodeFolder(this.disk.home()).folder;
  }

  public async personalFolder(options?: SkillFolderOptions): Promise<string> {
    const source = this.agents.get(SKILL_FILES_AGENT).sessions?.skills?.source;
    return source?.from === "folders"
      ? source.personal(this.disk.home(), options)
      : join(await this.configFolder(), SKILLS_FOLDER);
  }

  public personalPlace(folder: string): string {
    const inHome = relative(this.disk.home(), folder);
    return inHome.startsWith("..") || isAbsolute(inHome)
      ? folder
      : join("~", inHome);
  }

  public async personal(options?: SkillFolderOptions): Promise<SkillFile[]> {
    return this.disk.files(await this.personalFolder(options));
  }

  public async project({
    root,
    commit,
  }: ProjectSkillsInput): Promise<SkillFile[]> {
    const atBase =
      commit === null
        ? null
        : await this.repos.baseFiles({
            root,
            commit,
            folder: PROJECT_SKILLS_FOLDER,
            keep: isSkillFile,
            maxBytes: SKILL_FILE_MAX_BYTES,
          });
    return atBase === null
      ? this.disk.files(join(root, PROJECT_SKILLS_FOLDER))
      : atBase.map(({ path, text }) => ({
          folder: path.slice(0, path.indexOf("/")),
          text,
        }));
  }

  public projectAtBase(root: string): Promise<SkillFile[]> {
    return this.projectAtStart({ root, ref: null });
  }

  public async projectAtStart({
    root,
    ref,
  }: RepoStartInput): Promise<SkillFile[]> {
    const base = await this.repos.startAt({ root, ref });
    return this.project({ root, commit: base?.commit ?? null });
  }
}
