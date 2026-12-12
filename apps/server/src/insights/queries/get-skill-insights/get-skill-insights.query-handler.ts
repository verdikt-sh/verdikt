import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DAYS_IN_PERIOD } from "@repo/server-contract/insights.contract";

import { periodStart } from "~/insights/domain/period/period-start";
import { GetSkillInsightsQuery } from "~/insights/queries/get-skill-insights/get-skill-insights.query";
import type {
  GetSkillInsightsResponseDto,
  StartedFlow,
} from "~/insights/queries/get-skill-insights/get-skill-insights.response.dto";
import {
  type FlowStart,
  SkillUsesService,
} from "~/skill-uses/skill-uses.service";

function latestSteps(starts: readonly FlowStart[]): number | null {
  return (
    starts
      .toSorted(
        (left, right) => right.startedAt.getTime() - left.startedAt.getTime(),
      )
      .find(({ steps }) => steps !== null)?.steps ?? null
  );
}

function byFlow(starts: readonly FlowStart[]): StartedFlow[] {
  return [...Map.groupBy(starts, (start) => start.flow)]
    .map(([flow, own]) => ({
      flow,
      steps: latestSteps(own),
      starts: own.length,
      members: new Set(own.map((start) => start.memberId)).size,
      reachedLast: own.filter((start) => start.reachedLast).length,
    }))
    .toSorted(
      (left, right) =>
        right.starts - left.starts || left.flow.localeCompare(right.flow),
    );
}

@QueryHandler(GetSkillInsightsQuery)
@Injectable()
export class GetSkillInsightsQueryHandler implements IQueryHandler<GetSkillInsightsQuery> {
  public constructor(
    private readonly clock: ClockService,
    private readonly skillUses: SkillUsesService,
  ) {}

  public async execute({
    props,
  }: GetSkillInsightsQuery): Promise<GetSkillInsightsResponseDto> {
    const filters = {
      since: periodStart({
        days: DAYS_IN_PERIOD[props.period],
        now: this.clock.now(),
      }),
      repoName: props.repo,
      memberId: props.member,
      level: props.level,
    };
    const [skills, starts] = await Promise.all([
      this.skillUses.skills({ ...filters, until: null, caller: props.caller }),
      this.skillUses.flowStarts(filters),
    ]);
    return { skills, flows: byFlow(starts) };
  }
}
