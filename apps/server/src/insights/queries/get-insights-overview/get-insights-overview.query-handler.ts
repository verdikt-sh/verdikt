import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DAYS_IN_PERIOD } from "@repo/server-contract/insights.contract";

import { AccountsService } from "~/accounts/accounts.service";
import {
  type ConversationFigures,
  ConversationsService,
} from "~/conversations/conversations.service";
import { FrictionsService } from "~/frictions/frictions.service";
import { usesPerDay } from "~/insights/domain/period/period-days";
import {
  periodStart,
  previousPeriodStart,
} from "~/insights/domain/period/period-start";
import { toInsightFrictions } from "~/insights/mappers/insight-friction.mapper";
import {
  type GetInsightsOverviewProps,
  GetInsightsOverviewQuery,
} from "~/insights/queries/get-insights-overview/get-insights-overview.query";
import type { GetInsightsOverviewResponseDto } from "~/insights/queries/get-insights-overview/get-insights-overview.response.dto";
import { SkillUsesService } from "~/skill-uses/skill-uses.service";
import { StorageService } from "~/storage/storage.service";
import { type WrittenComments, SyncService } from "~/sync/sync.service";

const TOP_SKILLS = 6;

const LATEST_FRICTIONS = 3;

interface Spans {
  current: { since: Date; until: null };
  previous: { since: Date; until: Date };
}

function conversationsIn(figures: readonly ConversationFigures[]): number {
  return figures.reduce((sum, row) => sum + row.conversations, 0);
}

function commentsIn(written: readonly WrittenComments[]): number {
  return written.reduce((sum, row) => sum + row.comments, 0);
}

@QueryHandler(GetInsightsOverviewQuery)
@Injectable()
export class GetInsightsOverviewQueryHandler implements IQueryHandler<GetInsightsOverviewQuery> {
  public constructor(
    private readonly clock: ClockService,
    private readonly accounts: AccountsService,
    private readonly conversations: ConversationsService,
    private readonly frictions: FrictionsService,
    private readonly skillUses: SkillUsesService,
    private readonly sync: SyncService,
    private readonly storage: StorageService,
  ) {}

  public async execute({
    props,
  }: GetInsightsOverviewQuery): Promise<GetInsightsOverviewResponseDto> {
    const period = {
      days: DAYS_IN_PERIOD[props.period],
      now: this.clock.now(),
    };
    const since = periodStart(period);
    const spans: Spans = {
      current: { since, until: null },
      previous: { since: previousPeriodStart(period), until: since },
    };
    const [skills, flowStarts, frictions, conversations, comments, stored] =
      await Promise.all([
        this.skillFigures(props, spans),
        this.flowStartTile(props, spans),
        this.frictionFigures(props, spans),
        this.conversationTile(props, spans),
        this.commentTile(props, spans),
        this.storage.stored(),
      ]);
    return {
      tiles: {
        skillUses: skills.tile,
        flowStarts,
        frictions: frictions.tile,
        conversations,
        comments,
      },
      perDay: usesPerDay(period, skills.perDay),
      topSkills: skills.top,
      latestFrictions: frictions.latest,
      stored,
    };
  }

  private async skillFigures(
    props: GetInsightsOverviewProps,
    { current, previous }: Spans,
  ) {
    const filters = {
      repoName: props.repo,
      memberId: props.member,
      level: null,
      caller: null,
    };
    const [skills, before, perDay] = await Promise.all([
      this.skillUses.skills({ ...filters, ...current }),
      this.skillUses.count({ ...filters, ...previous }),
      this.skillUses.perDay({ ...filters, ...current }),
    ]);
    return {
      tile: {
        current: skills.reduce((sum, { uses }) => sum + uses, 0),
        previous: before,
      },
      perDay,
      top: skills
        .slice(0, TOP_SKILLS)
        .map(({ skill, level, uses }) => ({ skill, level, uses })),
    };
  }

  private async flowStartTile(
    props: GetInsightsOverviewProps,
    { current, previous }: Spans,
  ) {
    const starts = await this.skillUses.flowStarts({
      since: previous.since,
      repoName: props.repo,
      memberId: props.member,
      level: null,
    });
    const now = starts.filter(
      (start) => start.startedAt >= current.since,
    ).length;
    return { current: now, previous: starts.length - now };
  }

  private async frictionFigures(
    props: GetInsightsOverviewProps,
    { current, previous }: Spans,
  ) {
    const filters = {
      repoName: props.repo,
      memberId: props.member,
      search: "",
    };
    const [found, before, members] = await Promise.all([
      this.frictions.find({
        ...filters,
        ...current,
        limit: LATEST_FRICTIONS,
      }),
      this.frictions.find({ ...filters, ...previous, limit: 0 }),
      this.accounts.directory(),
    ]);
    const tasks = await this.sync.sharedTasks([
      ...new Set(found.latest.map(({ taskId }) => taskId)),
    ]);
    return {
      tile: { current: found.total, previous: before.total },
      latest: toInsightFrictions(found.latest, { tasks, members }),
    };
  }

  private async conversationTile(
    props: GetInsightsOverviewProps,
    { current, previous }: Spans,
  ) {
    const memberId = props.member;
    const [copied, before] = await Promise.all([
      this.conversations.figures({ ...current, memberId }),
      this.conversations.figures({ ...previous, memberId }),
    ]);
    const tasks =
      props.repo === null
        ? []
        : await this.sync.sharedTasks([
            ...new Set([...copied, ...before].map(({ taskId }) => taskId)),
          ]);
    const inRepo = new Set(
      tasks
        .filter(({ repoName }) => repoName === props.repo)
        .map(({ id }) => id),
    );
    const isKept = ({ taskId }: ConversationFigures) =>
      props.repo === null || inRepo.has(taskId);
    return {
      current: conversationsIn(copied.filter(isKept)),
      previous: conversationsIn(before.filter(isKept)),
    };
  }

  private async commentTile(
    props: GetInsightsOverviewProps,
    { current, previous }: Spans,
  ) {
    const filters = { repoName: props.repo, memberId: props.member };
    const [written, before] = await Promise.all([
      this.sync.writtenComments({ ...filters, ...current }),
      this.sync.writtenComments({ ...filters, ...previous }),
    ]);
    return { current: commentsIn(written), previous: commentsIn(before) };
  }
}
