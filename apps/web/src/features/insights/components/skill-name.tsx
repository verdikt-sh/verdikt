import type { InsightsSkillLevel } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";

type SkillNameProps = { skill: string; level: InsightsSkillLevel };

const LEVEL_NAMES: Record<InsightsSkillLevel, string> = {
  org: "Org",
  repo: "Repo",
};

export function SkillName({ skill, level }: SkillNameProps) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-mono wrap-anywhere">{skill}</span>
      <Badge variant="tag">{LEVEL_NAMES[level]}</Badge>
    </span>
  );
}
