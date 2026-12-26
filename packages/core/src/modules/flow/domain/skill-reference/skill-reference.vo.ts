import { ValueObject } from "@repo/core/libs/ddd/value-object.base";

const REFERENCE_START = "${{";

const INPUT_ALONE =
  /^\$\{\{\s*inputs\.(?<name>[A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/u;

export interface SkillReferenceProps {
  skill: string;
}

export class SkillReferenceVO extends ValueObject<SkillReferenceProps> {
  public isWritten(): boolean {
    return !this.props.skill.includes(REFERENCE_START);
  }

  public input(): string | null {
    return INPUT_ALONE.exec(this.props.skill)?.groups?.name ?? null;
  }

  protected validate(): void {}
}
