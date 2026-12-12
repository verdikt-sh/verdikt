import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DAYS_IN_PERIOD } from "@repo/server-contract/insights.contract";

import { AccountsService } from "~/accounts/accounts.service";
import {
  type ConversationFigures,
  ConversationsService,
} from "~/conversations/conversations.service";
import { periodStart } from "~/insights/domain/period/period-start";
import { GetConversationInsightsQuery } from "~/insights/queries/get-conversation-insights/get-conversation-insights.query";
import type {
  ConversationTotals,
  GetConversationInsightsResponseDto,
} from "~/insights/queries/get-conversation-insights/get-conversation-insights.response.dto";
import { SyncService } from "~/sync/sync.service";

interface RepoFigures extends ConversationFigures {
  repo: string | null;
}

function totalsOf(figures: readonly RepoFigures[]): ConversationTotals {
  return {
    conversations: figures.reduce((sum, row) => sum + row.conversations, 0),
    tasks: new Set(figures.map((row) => row.taskId)).size,
    bytes: figures.reduce((sum, row) => sum + row.storedBytes, 0),
  };
}

function mostFirst(
  left: ConversationTotals,
  right: ConversationTotals,
): number {
  return right.conversations - left.conversations || right.bytes - left.bytes;
}

@QueryHandler(GetConversationInsightsQuery)
@Injectable()
export class GetConversationInsightsQueryHandler implements IQueryHandler<GetConversationInsightsQuery> {
  public constructor(
    private readonly clock: ClockService,
    private readonly accounts: AccountsService,
    private readonly conversations: ConversationsService,
    private readonly sync: SyncService,
  ) {}

  public async execute({
    props,
  }: GetConversationInsightsQuery): Promise<GetConversationInsightsResponseDto> {
    const [copied, members] = await Promise.all([
      this.conversations.figures({
        since: periodStart({
          days: DAYS_IN_PERIOD[props.period],
          now: this.clock.now(),
        }),
        until: null,
        memberId: props.member,
      }),
      this.accounts.directory(),
    ]);
    const figures = (await this.withRepos(copied)).filter(
      (row) => props.repo === null || row.repo === props.repo,
    );
    const names = new Map(members.map((member) => [member.id, member.name]));
    const { conversations, tasks, bytes } = totalsOf(figures);
    return {
      conversations,
      tasks,
      storedBytes: bytes,
      averageBytes: conversations === 0 ? 0 : Math.round(bytes / conversations),
      byMember: [...Map.groupBy(figures, (row) => row.memberId)]
        .map(([memberId, rows]) => ({
          memberId,
          name: names.get(memberId) ?? null,
          ...totalsOf(rows),
        }))
        .toSorted(mostFirst),
      byRepo: [...Map.groupBy(figures, (row) => row.repo)]
        .map(([repo, rows]) => ({ repo, ...totalsOf(rows) }))
        .toSorted(mostFirst),
    };
  }

  private async withRepos(
    figures: readonly ConversationFigures[],
  ): Promise<RepoFigures[]> {
    const tasks = await this.sync.sharedTasks([
      ...new Set(figures.map((row) => row.taskId)),
    ]);
    const repos = new Map(tasks.map((task) => [task.id, task.repoName]));
    return figures.map((row) => ({
      ...row,
      repo: repos.get(row.taskId) ?? null,
    }));
  }
}
