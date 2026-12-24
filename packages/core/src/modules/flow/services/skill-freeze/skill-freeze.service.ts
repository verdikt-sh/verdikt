import { Injectable } from "@nestjs/common";
import type { FlowOrigin } from "@repo/core/modules/flow/domain/flow/flow-origin.types";
import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  type FrozenSkill,
  SkillService,
  type SkillVersion,
  type UnreadSkill,
} from "@repo/core/modules/skill/skill.service";

export interface FlowSkills {
  versions: SkillVersion[];
  frozen: FrozenSkill[];
  refusal: string | null;
  unread: ReadonlySet<string>;
}

const REFUSALS: Readonly<Record<UnreadSkill["reason"], string>> = {
  missing: "it is not there any more",
  unreadable: "its folder cannot be read",
  "too-big": "its folder is over 64 MB or 5,000 files",
};

@Injectable()
export class SkillFreezeService {
  public constructor(private readonly skills: SkillService) {}

  public async frozenOf({
    flow,
    origin,
  }: {
    flow: Flow;
    origin: Pick<FlowOrigin, "skills" | "shelves">;
  }): Promise<FlowSkills> {
    const steps = (flow.definition?.steps ?? []).filter(
      (step) => step.kind === "skill",
    );
    const called = new Set(steps.map(({ skill }) => skill));
    const anyOffered = steps.some(({ foreach }) => foreach !== null);
    const { skills, unread } = await this.skills.frozen({
      names: [...called, ...(anyOffered ? origin.skills : [])],
      shelves: origin.shelves,
    });
    const refused = unread.find(({ skill }) => called.has(skill)) ?? null;
    return {
      versions: skills.map(({ skill, level, digest }) => ({
        skill,
        level,
        digest,
      })),
      frozen: skills,
      unread: new Set(unread.map(({ skill }) => skill)),
      refusal:
        refused === null
          ? null
          : `Verdikt cannot keep the skill /${refused.skill} for this run: ${REFUSALS[refused.reason]}.`,
    };
  }
}
