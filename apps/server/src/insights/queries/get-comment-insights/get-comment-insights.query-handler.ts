import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DAYS_IN_PERIOD,
  DOCUMENTS_SHOWN,
} from "@repo/server-contract/insights.contract";

import { AccountsService } from "~/accounts/accounts.service";
import {
  periodStart,
  previousPeriodStart,
} from "~/insights/domain/period/period-start";
import { GetCommentInsightsQuery } from "~/insights/queries/get-comment-insights/get-comment-insights.query";
import type {
  DocumentComments,
  GetCommentInsightsResponseDto,
  MemberComments,
} from "~/insights/queries/get-comment-insights/get-comment-insights.response.dto";
import {
  type StartedThreads,
  type WrittenComments,
  SyncService,
} from "~/sync/sync.service";

type Contribution = StartedThreads | WrittenComments;

interface Contributions {
  threads: readonly StartedThreads[];
  comments: readonly WrittenComments[];
}

function threadsIn(rows: readonly StartedThreads[]): number {
  return rows.reduce((sum, row) => sum + row.threads, 0);
}

function openIn(rows: readonly StartedThreads[]): number {
  return rows.reduce((sum, row) => sum + row.open, 0);
}

function commentsIn(rows: readonly WrittenComments[]): number {
  return rows.reduce((sum, row) => sum + row.comments, 0);
}

function documentOf({ task, path }: Contribution): string {
  return JSON.stringify([task.id, path]);
}

@QueryHandler(GetCommentInsightsQuery)
@Injectable()
export class GetCommentInsightsQueryHandler implements IQueryHandler<GetCommentInsightsQuery> {
  public constructor(
    private readonly clock: ClockService,
    private readonly accounts: AccountsService,
    private readonly sync: SyncService,
  ) {}

  public async execute({
    props,
  }: GetCommentInsightsQuery): Promise<GetCommentInsightsResponseDto> {
    const period = {
      days: DAYS_IN_PERIOD[props.period],
      now: this.clock.now(),
    };
    const since = periodStart(period);
    const filters = { repoName: props.repo, memberId: props.member };
    const [threads, comments, previous, members] = await Promise.all([
      this.sync.startedThreads({ ...filters, since, until: null }),
      this.sync.writtenComments({ ...filters, since, until: null }),
      this.sync.startedThreads({
        ...filters,
        since: previousPeriodStart(period),
        until: since,
      }),
      this.accounts.directory(),
    ]);
    const names = new Map(members.map((member) => [member.id, member.name]));
    const documents = this.byDocument({ threads, comments });
    return {
      threads: threadsIn(threads),
      previousThreads: threadsIn(previous),
      comments: commentsIn(comments),
      open: openIn(threads),
      documents: documents.length,
      byMember: this.byMember({ threads, comments }, names),
      byDocument: documents.slice(0, DOCUMENTS_SHOWN),
    };
  }

  private byMember(
    { threads, comments }: Contributions,
    names: ReadonlyMap<string, string>,
  ): MemberComments[] {
    const ids = new Set(
      [...threads, ...comments].map(({ memberId }) => memberId),
    );
    return [...ids]
      .map((id) => ({
        memberId: id,
        name: names.get(id) ?? null,
        threads: threadsIn(threads.filter(({ memberId }) => memberId === id)),
        comments: commentsIn(
          comments.filter(({ memberId }) => memberId === id),
        ),
      }))
      .toSorted(
        (left, right) =>
          right.comments - left.comments || right.threads - left.threads,
      );
  }

  private byDocument({ threads, comments }: Contributions): DocumentComments[] {
    const started = Map.groupBy(threads, documentOf);
    const contributions = Map.groupBy([...threads, ...comments], documentOf);
    return [...contributions]
      .flatMap(([document, [first, ...others]]) => {
        if (first === undefined) {
          return [];
        }
        const own = started.get(document) ?? [];
        return {
          taskId: first.task.id,
          taskTitle: first.task.title,
          path: first.path,
          repo: first.task.repoName,
          threads: threadsIn(own),
          open: openIn(own),
          lastAt: others.reduce(
            (last, { lastAt }) => (lastAt > last ? lastAt : last),
            first.lastAt,
          ),
        };
      })
      .toSorted(
        (left, right) =>
          right.threads - left.threads ||
          right.lastAt.getTime() - left.lastAt.getTime(),
      );
  }
}
