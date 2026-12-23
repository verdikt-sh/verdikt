import type { SkillFolderRead } from "@repo/core/modules/skill/domain/skill/skill-version.types";
import type { SkillFile } from "@repo/core/modules/skill/domain/skill/skill.types";

export const SKILL_DISK_PORT = Symbol("SKILL_DISK_PORT");

export const SKILL_FILE_MAX_BYTES = 16 * 1024;

export interface SkillFolderInput {
  path: string;
  linksWithin: string | null;
}

export interface SkillDiskPort {
  home(): string;
  files(skillsFolder: string): Promise<SkillFile[]>;
  folder(input: SkillFolderInput): Promise<SkillFolderRead>;
}
