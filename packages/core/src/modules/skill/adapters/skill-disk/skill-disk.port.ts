import type { SkillFolderRead } from "@repo/core/modules/skill/domain/skill/skill-version.types";
import type { SkillFile } from "@repo/core/modules/skill/domain/skill/skill.types";

export const SKILL_DISK_PORT = Symbol("SKILL_DISK_PORT");

export const SKILL_FILE_MAX_BYTES = 16 * 1024;

export interface SkillFolderInput {
  path: string;
  linksWithin: string | null;
  leavesOut?: (source: string, kind: "file" | "folder") => boolean;
}

export interface SkillPathInput {
  root: string;
  path: string;
}

export interface SkillDiskPort {
  home(): string;
  files(skillsFolder: string): Promise<SkillFile[]>;
  folder(input: SkillFolderInput): Promise<SkillFolderRead>;
  sourceOf(input: SkillPathInput): Promise<string | null>;
  mayHoldFile(input: SkillPathInput): Promise<boolean>;
}
