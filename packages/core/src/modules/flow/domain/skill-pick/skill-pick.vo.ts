import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import {
  NEW_FLOW_LEVELS,
  type NewFlowLevel,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { SkillPick } from "@repo/core/modules/flow/domain/skill-pick/skill-pick.types";

const PICKED = /^(?:(?<level>project|personal)\/|\/)?(?<skill>[^\s/]\S*)$/u;

export interface SkillPickProps {
  text: string;
}

export class SkillPickVO extends ValueObject<SkillPickProps> {
  public static textOf({
    skill,
    level,
  }: {
    skill: string;
    level: string;
  }): string {
    return `${level}/${skill}`;
  }

  public picked(): Omit<SkillPick, "input"> | null {
    const { level: written, skill } =
      PICKED.exec(this.props.text.trim())?.groups ?? {};
    const level: NewFlowLevel | null =
      NEW_FLOW_LEVELS.find((known) => known === written) ?? null;
    return skill === undefined ? null : { skill, level };
  }

  protected validate(): void {}
}
