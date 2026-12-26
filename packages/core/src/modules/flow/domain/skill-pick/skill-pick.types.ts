import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface SkillPick {
  input: string;
  skill: string;
  level: NewFlowLevel | null;
}
