import type { SkillLevel } from "@repo/core/modules/skill/domain/skill/skill.types";

export interface SkillFolderFile {
  path: string;
  bytes: Uint8Array;
  executable: boolean;
}

export interface PlacedSkillFile extends SkillFolderFile {
  source: string;
  linked: boolean;
}

export interface SkillFileChange {
  path: string;
  change: "changed" | "new" | "deleted";
  discarded: boolean;
}

export interface SkillDifferences {
  added: PlacedSkillFile[];
  gone: string[];
  edited: string[];
}

export interface ChangedSkills {
  changes: ReadonlyMap<string, SkillFileChange[]>;
  folders: string[];
}

export type SkillFolderRead =
  | { kind: "files"; files: PlacedSkillFile[] }
  | { kind: "too-big" }
  | { kind: "unreadable" };

export type SkillShelf =
  | { level: "personal" }
  | {
      level: "project";
      root: string;
      commit: string | null;
      only: ReadonlySet<string> | null;
    };

export interface SkillVersion {
  skill: string;
  level: SkillLevel;
  digest: string;
}

export interface FrozenSkill extends SkillVersion {
  files: readonly SkillFolderFile[];
}

export interface UnreadSkill {
  skill: string;
  reason: "missing" | "too-big" | "unreadable";
}

export interface FrozenSkills {
  skills: FrozenSkill[];
  unread: UnreadSkill[];
}
