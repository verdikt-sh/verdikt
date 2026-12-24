import type { SkillFolderFile } from "@repo/core/modules/skill/domain/skill/skill-version.types";

export const SKILL_STORE_PORT = Symbol("SKILL_STORE_PORT");

export interface PluginSkill {
  folder: string;
  digest: string;
}

export interface SkillPluginInput {
  id: string;
  name: string;
  skills: readonly PluginSkill[];
}

export interface SkillStoreUse {
  digests: ReadonlySet<string>;
  savedBefore: Date;
}

export interface SkillStorePort {
  save(input: {
    digest: string;
    files: readonly SkillFolderFile[];
  }): Promise<void>;
  openPlugin(input: SkillPluginInput): Promise<string>;
  closePlugin(id: string): Promise<void>;
  keepPlugins(ids: ReadonlySet<string>): Promise<void>;
  keepVersions(use: SkillStoreUse): Promise<void>;
}
