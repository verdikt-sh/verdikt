export const FROZEN_SKILLS_PLUGIN = "verdikt-flow";

const NAMESPACE_SEPARATOR = ":";
const NAMESPACE_IN_A_FOLDER = "__";

export interface FrozenSkillsPlugin {
  folder: string;
  skills: readonly string[];
}

export function frozenSkillFolderOf(skill: string): string {
  return skill.replaceAll(NAMESPACE_SEPARATOR, NAMESPACE_IN_A_FOLDER);
}

export function frozenSkillCallOf(skill: string): string {
  return `${FROZEN_SKILLS_PLUGIN}${NAMESPACE_SEPARATOR}${frozenSkillFolderOf(skill)}`;
}

export function skillOfCall(call: string): string {
  const prefix = `${FROZEN_SKILLS_PLUGIN}${NAMESPACE_SEPARATOR}`;
  return call.startsWith(prefix)
    ? call
        .slice(prefix.length)
        .replace(NAMESPACE_IN_A_FOLDER, NAMESPACE_SEPARATOR)
    : call;
}
