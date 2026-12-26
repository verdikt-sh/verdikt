import type {
  FlowInput,
  FlowSummary,
  ListedSkillLevel,
  Skill,
} from "@repo/sdk";

import type { OfferedSkills } from "~/api/skill.queries";
import { controlOf, type FormValues } from "~/features/new-task/lib/flow-form";
import { messageOf } from "~/lib/messages";
import { matching } from "~/lib/name-matching";
import { skillPickIn, skillPickText } from "~/lib/skill-pick";

export const SKILL_LEVEL_TITLES = {
  project: "This repository",
  personal: "Your skills",
} as const satisfies Record<ListedSkillLevel, string>;

const LEVELS = ["project", "personal"] as const;

const SHOWN_AT_MOST = 200;

type Offered = Pick<OfferedSkills, "skills" | "outranked">;

export type ShownSkillPick = {
  name: string;
  skill: Skill | null;
  sameNameElsewhere: boolean;
};

export type FoundSkills = {
  groups: { level: ListedSkillLevel; skills: Skill[] }[];
  hidden: number;
};

export function skillValueOf({
  level,
  name,
}: Pick<Skill, "level" | "name">): string {
  return skillPickText({ skill: name, level });
}

function everySkillOf({ skills, outranked }: Offered): Skill[] {
  return [...skills, ...outranked].toSorted((one, other) =>
    one.name.localeCompare(other.name),
  );
}

export function foundSkills(offered: Offered, typed: string): FoundSkills {
  const wanted = typed.trim().replace(/^\//u, "");
  const every = everySkillOf(offered);
  const found = LEVELS.flatMap((level) =>
    matching(
      every.filter((skill) => skill.level === level),
      wanted,
    ),
  );
  const shown = found.slice(0, SHOWN_AT_MOST);
  return {
    groups: LEVELS.map((level) => ({
      level,
      skills: shown.filter((skill) => skill.level === level),
    })).filter(({ skills }) => skills.length > 0),
    hidden: found.length - shown.length,
  };
}

export function skillPickOf(
  value: string,
  { offered, flowLevel }: { offered: Offered; flowLevel: FlowSummary["level"] },
): ShownSkillPick | null {
  const pick = skillPickIn(value);
  if (pick === null) {
    return null;
  }
  const { skill: name, level } = pick;
  const named = everySkillOf(offered).filter((skill) => skill.name === name);
  const skill =
    named.find((one) => one.level === (level ?? flowLevel)) ??
    (level === null ? named[0] : undefined);
  return { name, skill: skill ?? null, sameNameElsewhere: named.length > 1 };
}

export function goneSkillsOf(
  inputs: readonly FlowInput[],
  { values, skills }: { values: FormValues; skills: OfferedSkills },
): FormValues {
  if (skills.loading || skills.failed) {
    return {};
  }
  const every = everySkillOf(skills);
  return Object.fromEntries(
    inputs.flatMap((input) => {
      const pick =
        controlOf(input) === "skill"
          ? skillPickIn(values[input.name] ?? "")
          : null;
      if (typeof pick?.level !== "string") {
        return [];
      }
      return every.some(
        ({ name, level }) => name === pick.skill && level === pick.level,
      )
        ? []
        : [
            [
              input.name,
              messageOf("FLOW_FORM.SKILL_GONE", { skill: pick.skill }).text,
            ],
          ];
    }),
  );
}
