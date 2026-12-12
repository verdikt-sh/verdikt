import type {
  InsightsComments,
  InsightsConversations,
  InsightsFilterChoices,
  InsightsFilters,
  InsightsFriction,
  InsightsFrictions,
  InsightsFrictionsInput,
  InsightsLoad,
  InsightsOverview,
  InsightsSkillLevel,
  InsightsSkills,
  InsightsSkillsInput,
} from "@repo/server-contract/insights.contract";

import { GetCommentInsightsQuery } from "~/insights/queries/get-comment-insights/get-comment-insights.query";
import type { GetCommentInsightsResponseDto } from "~/insights/queries/get-comment-insights/get-comment-insights.response.dto";
import { GetConversationInsightsQuery } from "~/insights/queries/get-conversation-insights/get-conversation-insights.query";
import type { GetConversationInsightsResponseDto } from "~/insights/queries/get-conversation-insights/get-conversation-insights.response.dto";
import { GetInsightsOverviewQuery } from "~/insights/queries/get-insights-overview/get-insights-overview.query";
import type { GetInsightsOverviewResponseDto } from "~/insights/queries/get-insights-overview/get-insights-overview.response.dto";
import { GetLoadInsightsQuery } from "~/insights/queries/get-load-insights/get-load-insights.query";
import type {
  GetLoadInsightsResponseDto,
  LoadFigures,
} from "~/insights/queries/get-load-insights/get-load-insights.response.dto";
import { GetSkillInsightsQuery } from "~/insights/queries/get-skill-insights/get-skill-insights.query";
import type { GetSkillInsightsResponseDto } from "~/insights/queries/get-skill-insights/get-skill-insights.response.dto";
import { ListInsightFiltersQuery } from "~/insights/queries/list-insight-filters/list-insight-filters.query";
import type { ListInsightFiltersResponseDto } from "~/insights/queries/list-insight-filters/list-insight-filters.response.dto";
import { ListInsightFrictionsQuery } from "~/insights/queries/list-insight-frictions/list-insight-frictions.query";
import type {
  InsightFriction,
  ListInsightFrictionsResponseDto,
} from "~/insights/queries/list-insight-frictions/list-insight-frictions.response.dto";

const STORED_LEVELS = {
  org: "organisation",
  repo: "project",
} as const satisfies Record<InsightsSkillLevel, string>;

const SHOWN_LEVELS = {
  organisation: "org",
  project: "repo",
} as const satisfies Record<string, InsightsSkillLevel>;

export function toListInsightFiltersQuery(): ListInsightFiltersQuery {
  return new ListInsightFiltersQuery();
}

export function toInsightsFilterChoices(
  choices: ListInsightFiltersResponseDto,
): InsightsFilterChoices {
  return { members: choices.members, repos: choices.repos };
}

export function toListInsightFrictionsQuery(
  input: InsightsFrictionsInput,
): ListInsightFrictionsQuery {
  return new ListInsightFrictionsQuery({
    period: input.period,
    repo: input.repo,
    member: input.member,
    search: input.search,
  });
}

function toInsightsFriction(row: InsightFriction): InsightsFriction {
  return {
    id: row.id,
    sentence: row.sentence,
    taskTitle: row.taskTitle,
    repo: row.repo,
    memberId: row.memberId,
    memberName: row.memberName,
    at: row.at.toISOString(),
  };
}

export function toInsightsFrictions(
  found: ListInsightFrictionsResponseDto,
): InsightsFrictions {
  return {
    total: found.total,
    rows: found.rows.map(toInsightsFriction),
  };
}

export function toGetConversationInsightsQuery(
  input: InsightsFilters,
): GetConversationInsightsQuery {
  return new GetConversationInsightsQuery({
    period: input.period,
    repo: input.repo,
    member: input.member,
  });
}

export function toInsightsConversations(
  found: GetConversationInsightsResponseDto,
): InsightsConversations {
  return {
    conversations: found.conversations,
    tasks: found.tasks,
    storedBytes: found.storedBytes,
    averageBytes: found.averageBytes,
    byMember: found.byMember.map((row) => ({
      memberId: row.memberId,
      name: row.name,
      conversations: row.conversations,
      tasks: row.tasks,
      bytes: row.bytes,
    })),
    byRepo: found.byRepo.map((row) => ({
      repo: row.repo,
      conversations: row.conversations,
      tasks: row.tasks,
      bytes: row.bytes,
    })),
  };
}

export function toGetCommentInsightsQuery(
  input: InsightsFilters,
): GetCommentInsightsQuery {
  return new GetCommentInsightsQuery({
    period: input.period,
    repo: input.repo,
    member: input.member,
  });
}

export function toInsightsComments(
  found: GetCommentInsightsResponseDto,
): InsightsComments {
  return {
    threads: found.threads,
    previousThreads: found.previousThreads,
    comments: found.comments,
    open: found.open,
    documents: found.documents,
    byMember: found.byMember.map((row) => ({
      memberId: row.memberId,
      name: row.name,
      threads: row.threads,
      comments: row.comments,
    })),
    byDocument: found.byDocument.map((row) => ({
      taskId: row.taskId,
      taskTitle: row.taskTitle,
      path: row.path,
      repo: row.repo,
      threads: row.threads,
      open: row.open,
      lastAt: row.lastAt.toISOString(),
    })),
  };
}

export function toGetSkillInsightsQuery(
  input: InsightsSkillsInput,
): GetSkillInsightsQuery {
  return new GetSkillInsightsQuery({
    period: input.period,
    repo: input.repo,
    member: input.member,
    level: input.level === null ? null : STORED_LEVELS[input.level],
    caller: input.caller,
  });
}

export function toInsightsSkills(
  found: GetSkillInsightsResponseDto,
): InsightsSkills {
  return {
    skills: found.skills.map((row) => ({
      skill: row.skill,
      level: SHOWN_LEVELS[row.level],
      uses: row.uses,
      members: row.members,
      byPerson: row.byPerson,
      byFlow: row.byFlow,
      byAgent: row.byAgent,
    })),
    flows: found.flows.map((row) => ({
      flow: row.flow,
      steps: row.steps,
      starts: row.starts,
      members: row.members,
      reachedLast: row.reachedLast,
    })),
  };
}

export function toGetInsightsOverviewQuery(
  input: InsightsFilters,
): GetInsightsOverviewQuery {
  return new GetInsightsOverviewQuery({
    period: input.period,
    repo: input.repo,
    member: input.member,
  });
}

export function toInsightsOverview(
  found: GetInsightsOverviewResponseDto,
): InsightsOverview {
  return {
    tiles: found.tiles,
    perDay: found.perDay,
    topSkills: found.topSkills.map((row) => ({
      skill: row.skill,
      level: SHOWN_LEVELS[row.level],
      uses: row.uses,
    })),
    latestFrictions: found.latestFrictions.map(toInsightsFriction),
    stored: found.stored,
  };
}

export function toGetLoadInsightsQuery(
  input: InsightsFilters,
): GetLoadInsightsQuery {
  return new GetLoadInsightsQuery({
    period: input.period,
    repo: input.repo,
    member: input.member,
  });
}

function toLoadFigures({ cpuMedian, cpuPeak, memoryPeak }: LoadFigures) {
  return { cpuMedian, cpuPeak, memoryPeak };
}

export function toInsightsLoad(
  found: GetLoadInsightsResponseDto,
): InsightsLoad {
  return {
    sharing: found.sharing.map((row) => ({
      memberId: row.memberId,
      name: row.name,
      state: row.state,
      lastHour: row.lastHour?.toISOString() ?? null,
    })),
    tasks: found.tasks.map((row) => ({
      taskId: row.taskId,
      title: row.title,
      repo: row.repo,
      ...toLoadFigures(row),
    })),
    repos: found.repos.map((row) => ({
      repo: row.repo,
      ...toLoadFigures(row),
    })),
    byVersion: found.byVersion.map((row) => ({
      version: row.version,
      hours: row.hours,
      ...toLoadFigures(row),
    })),
    byCommit: found.byCommit.map((row) => ({
      commit: row.commit,
      hours: row.hours,
      ...toLoadFigures(row),
      lastSeenAt: row.lastSeenAt.toISOString(),
    })),
  };
}
