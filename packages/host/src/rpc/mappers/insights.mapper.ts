import { SetStoragePolicyCommand } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.command";
import type { SetStoragePolicyResponseDto } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.response.dto";
import { GetCommentInsightsQuery } from "@repo/core/modules/insights/queries/get-comment-insights/get-comment-insights.query";
import type { GetCommentInsightsResponseDto } from "@repo/core/modules/insights/queries/get-comment-insights/get-comment-insights.response.dto";
import { GetConversationInsightsQuery } from "@repo/core/modules/insights/queries/get-conversation-insights/get-conversation-insights.query";
import type { GetConversationInsightsResponseDto } from "@repo/core/modules/insights/queries/get-conversation-insights/get-conversation-insights.response.dto";
import { GetInsightsOverviewQuery } from "@repo/core/modules/insights/queries/get-insights-overview/get-insights-overview.query";
import type { GetInsightsOverviewResponseDto } from "@repo/core/modules/insights/queries/get-insights-overview/get-insights-overview.response.dto";
import { GetLoadInsightsQuery } from "@repo/core/modules/insights/queries/get-load-insights/get-load-insights.query";
import type { GetLoadInsightsResponseDto } from "@repo/core/modules/insights/queries/get-load-insights/get-load-insights.response.dto";
import { GetSkillInsightsQuery } from "@repo/core/modules/insights/queries/get-skill-insights/get-skill-insights.query";
import type { GetSkillInsightsResponseDto } from "@repo/core/modules/insights/queries/get-skill-insights/get-skill-insights.response.dto";
import { GetStorageInsightsQuery } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.query";
import type { GetStorageInsightsResponseDto } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.response.dto";
import { ListInsightFiltersQuery } from "@repo/core/modules/insights/queries/list-insight-filters/list-insight-filters.query";
import type { ListInsightFiltersResponseDto } from "@repo/core/modules/insights/queries/list-insight-filters/list-insight-filters.response.dto";
import { ListInsightFrictionsQuery } from "@repo/core/modules/insights/queries/list-insight-frictions/list-insight-frictions.query";
import type { ListInsightFrictionsResponseDto } from "@repo/core/modules/insights/queries/list-insight-frictions/list-insight-frictions.response.dto";
import { PreviewStoragePolicyQuery } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.query";
import type { PreviewStoragePolicyResponseDto } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.response.dto";
import type {
  InsightsComments,
  InsightsConversations,
  InsightsDisk,
  InsightsFilterChoices,
  InsightsFiltersInput,
  InsightsFriction,
  InsightsFrictions,
  InsightsFrictionsInput,
  InsightsLoad,
  InsightsOverview,
  InsightsSkills,
  InsightsSkillsInput,
  InsightsStorage,
  InsightsStorageInput,
  InsightsStorageLimitsInput,
  InsightsStoragePolicy,
  InsightsStoragePolicyInput,
  InsightsStoragePreview,
  InsightsTile,
  OrganisationInput,
} from "@repo/sdk";

export function toListInsightFiltersQuery({
  orgId,
}: OrganisationInput): ListInsightFiltersQuery {
  return new ListInsightFiltersQuery({ orgId });
}

export function toFilters({
  members,
  repos,
}: ListInsightFiltersResponseDto): InsightsFilterChoices {
  return { members: members.map(({ id, name }) => ({ id, name })), repos };
}

export function toListInsightFrictionsQuery({
  orgId,
  period,
  repo,
  member,
  search,
}: InsightsFrictionsInput): ListInsightFrictionsQuery {
  return new ListInsightFrictionsQuery({ orgId, period, repo, member, search });
}

export function toFrictions({
  total,
  rows,
}: ListInsightFrictionsResponseDto): InsightsFrictions {
  return { total, rows: rows.map(toFriction) };
}

function toFriction(friction: InsightsFriction): InsightsFriction {
  return {
    id: friction.id,
    sentence: friction.sentence,
    taskTitle: friction.taskTitle,
    repo: friction.repo,
    memberId: friction.memberId,
    memberName: friction.memberName,
    at: friction.at,
  };
}

export function toGetConversationInsightsQuery({
  orgId,
  period,
  repo,
  member,
}: InsightsFiltersInput): GetConversationInsightsQuery {
  return new GetConversationInsightsQuery({ orgId, period, repo, member });
}

export function toConversations(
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

export function toGetCommentInsightsQuery({
  orgId,
  period,
  repo,
  member,
}: InsightsFiltersInput): GetCommentInsightsQuery {
  return new GetCommentInsightsQuery({ orgId, period, repo, member });
}

export function toComments(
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
      lastAt: row.lastAt,
    })),
  };
}

export function toGetSkillInsightsQuery({
  orgId,
  period,
  repo,
  member,
  level,
  caller,
}: InsightsSkillsInput): GetSkillInsightsQuery {
  return new GetSkillInsightsQuery({
    orgId,
    period,
    repo,
    member,
    level,
    caller,
  });
}

export function toSkills(found: GetSkillInsightsResponseDto): InsightsSkills {
  return {
    skills: found.skills.map((row) => ({
      skill: row.skill,
      level: row.level,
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

export function toGetInsightsOverviewQuery({
  orgId,
  period,
  repo,
  member,
}: InsightsFiltersInput): GetInsightsOverviewQuery {
  return new GetInsightsOverviewQuery({ orgId, period, repo, member });
}

export function toOverview(
  found: GetInsightsOverviewResponseDto,
): InsightsOverview {
  return {
    tiles: {
      skillUses: toTile(found.tiles.skillUses),
      flowStarts: toTile(found.tiles.flowStarts),
      frictions: toTile(found.tiles.frictions),
      conversations: toTile(found.tiles.conversations),
      comments: toTile(found.tiles.comments),
    },
    perDay: found.perDay.map(({ day, uses }) => ({ day, uses })),
    topSkills: found.topSkills.map(({ skill, level, uses }) => ({
      skill,
      level,
      uses,
    })),
    latestFrictions: found.latestFrictions.map(toFriction),
    stored:
      found.stored === null
        ? null
        : {
            bytes: found.stored.bytes,
            disk: found.stored.disk === null ? null : toDisk(found.stored.disk),
          },
  };
}

function toTile({ current, previous }: InsightsTile): InsightsTile {
  return { current, previous };
}

function toDisk({ total, free }: InsightsDisk): InsightsDisk {
  return { total, free };
}

export function toGetLoadInsightsQuery({
  orgId,
  period,
  repo,
  member,
}: InsightsFiltersInput): GetLoadInsightsQuery {
  return new GetLoadInsightsQuery({ orgId, period, repo, member });
}

export function toLoad(found: GetLoadInsightsResponseDto): InsightsLoad {
  return {
    sharing: found.sharing.map(({ memberId, name, state, lastHour }) => ({
      memberId,
      name,
      state,
      lastHour,
    })),
    tasks: found.tasks.map((row) => ({
      taskId: row.taskId,
      title: row.title,
      repo: row.repo,
      cpuMedian: row.cpuMedian,
      cpuPeak: row.cpuPeak,
      memoryPeak: row.memoryPeak,
    })),
    repos: found.repos.map((row) => ({
      repo: row.repo,
      cpuMedian: row.cpuMedian,
      cpuPeak: row.cpuPeak,
      memoryPeak: row.memoryPeak,
    })),
    byVersion: found.byVersion.map((row) => ({
      version: row.version,
      hours: row.hours,
      cpuMedian: row.cpuMedian,
      cpuPeak: row.cpuPeak,
      memoryPeak: row.memoryPeak,
    })),
    byCommit: found.byCommit.map((row) => ({
      commit: row.commit,
      hours: row.hours,
      lastSeenAt: row.lastSeenAt,
      cpuMedian: row.cpuMedian,
      cpuPeak: row.cpuPeak,
      memoryPeak: row.memoryPeak,
    })),
  };
}

export function toGetStorageInsightsQuery({
  orgId,
  period,
}: InsightsStorageInput): GetStorageInsightsQuery {
  return new GetStorageInsightsQuery({ orgId, period });
}

export function toStorage(
  found: GetStorageInsightsResponseDto,
): InsightsStorage {
  return {
    total: found.total,
    disk: found.disk === null ? null : toDisk(found.disk),
    perMonth: found.perMonth,
    curve: found.curve.map(({ day, bytes }) => ({ day, bytes })),
    kinds: found.kinds.map(
      ({ kind, bytes, count, percent, runningOut, policy }) => ({
        kind,
        bytes,
        count,
        percent,
        runningOut,
        policy: {
          keep: policy.keep,
          maxAgeDays: policy.maxAgeDays,
          maxBytes: policy.maxBytes,
          revision: policy.revision,
        },
      }),
    ),
  };
}

export function toPreviewStoragePolicyQuery({
  orgId,
  kind,
  keep,
  maxAgeDays,
  maxBytes,
}: InsightsStorageLimitsInput): PreviewStoragePolicyQuery {
  return new PreviewStoragePolicyQuery({
    orgId,
    kind,
    keep,
    maxAgeDays,
    maxBytes,
  });
}

export function toStoragePreview({
  bytes,
  count,
  revision,
}: PreviewStoragePolicyResponseDto): InsightsStoragePreview {
  return { bytes, count, revision };
}

export function toSetStoragePolicyCommand({
  orgId,
  kind,
  keep,
  maxAgeDays,
  maxBytes,
  confirmed,
  revision,
}: InsightsStoragePolicyInput): SetStoragePolicyCommand {
  return new SetStoragePolicyCommand({
    orgId,
    kind,
    keep,
    maxAgeDays,
    maxBytes,
    confirmed,
    revision,
  });
}

export function toStoragePolicy({
  revision,
}: SetStoragePolicyResponseDto): InsightsStoragePolicy {
  return { revision };
}
