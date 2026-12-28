import type { RunnersOf } from "@repo/host/command/command-plan";
import { InsightsFiguresRunner } from "@repo/host/command/runners/insights/insights-figures.runner";
import { InsightsFrictionsRunner } from "@repo/host/command/runners/insights/insights-frictions.runner";
import { InsightsOverviewRunner } from "@repo/host/command/runners/insights/insights-overview.runner";
import { InsightsSkillsRunner } from "@repo/host/command/runners/insights/insights-skills.runner";
import { InsightsStorageRunner } from "@repo/host/command/runners/insights/insights-storage.runner";

export const insightsRunners: RunnersOf<"insights"> = {
  "insights frictions": new InsightsFrictionsRunner(),
  "insights conversations": new InsightsFiguresRunner("conversations"),
  "insights comments": new InsightsFiguresRunner("comments"),
  "insights skills": new InsightsSkillsRunner(),
  "insights overview": new InsightsOverviewRunner(),
  "insights load": new InsightsFiguresRunner("load"),
  "insights storage": new InsightsStorageRunner(),
};
