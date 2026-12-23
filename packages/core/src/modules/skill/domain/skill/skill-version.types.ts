import type { SkillLevel } from "@repo/core/modules/skill/domain/skill/skill.types";

export interface SkillFolderFile {
  path: string;
  bytes: Uint8Array;
  executable: boolean;
}

export type SkillFolderRead =
  | { kind: "files"; files: SkillFolderFile[] }
  | { kind: "too-big" }
  | { kind: "unreadable" };

export type SkillShelf =
  | { level: "personal" }
  | { level: "organisation" }
  | { level: "project"; root: string; commit: string | null };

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
