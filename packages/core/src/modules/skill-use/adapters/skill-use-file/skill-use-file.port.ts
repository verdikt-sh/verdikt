export const SKILL_USE_FILE_PORT = Symbol("SKILL_USE_FILE_PORT");

export interface SkillUseFileLine {
  text: string;
  end: number;
}

export interface SkillUseFilePort {
  append(line: string): Promise<void>;
  readFrom(
    offset: number,
    maxLines: number,
  ): Promise<readonly SkillUseFileLine[]>;
}
