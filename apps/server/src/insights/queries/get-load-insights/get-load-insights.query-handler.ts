import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DAYS_IN_PERIOD,
  LOAD_ROWS_SHOWN,
} from "@repo/server-contract/insights.contract";

import { AccountsService } from "~/accounts/accounts.service";
import { periodStart } from "~/insights/domain/period/period-start";
import { GetLoadInsightsQuery } from "~/insights/queries/get-load-insights/get-load-insights.query";
import type {
  GetLoadInsightsResponseDto,
  MemberLoadSharing,
} from "~/insights/queries/get-load-insights/get-load-insights.response.dto";
import { type LoadFigures, LoadService } from "~/load/load.service";
import { SyncService } from "~/sync/sync.service";

function figuresOf({ cpuMedian, cpuPeak, memoryPeak }: LoadFigures) {
  return { cpuMedian, cpuPeak, memoryPeak };
}

function heaviestFirst(left: LoadFigures, right: LoadFigures): number {
  return (
    right.cpuMedian - left.cpuMedian ||
    right.cpuPeak - left.cpuPeak ||
    (left.key < right.key ? -1 : 1)
  );
}

function latestFirst(left: LoadFigures, right: LoadFigures): number {
  return (
    right.lastHour.getTime() - left.lastHour.getTime() ||
    (left.key < right.key ? -1 : 1)
  );
}

function stateOf(answers: readonly boolean[]): MemberLoadSharing["state"] {
  if (answers.length === 0) {
    return "unknown";
  }
  return answers.includes(true) ? "shares" : "does-not-share";
}

@QueryHandler(GetLoadInsightsQuery)
@Injectable()
export class GetLoadInsightsQueryHandler implements IQueryHandler<GetLoadInsightsQuery> {
  public constructor(
    private readonly clock: ClockService,
    private readonly accounts: AccountsService,
    private readonly load: LoadService,
    private readonly sync: SyncService,
  ) {}

  public async execute({
    props: { period, repo, member },
  }: GetLoadInsightsQuery): Promise<GetLoadInsightsResponseDto> {
    const filters = {
      since: periodStart({
        days: DAYS_IN_PERIOD[period],
        now: this.clock.now(),
      }),
      memberId: member,
    };
    const inScope = (name: string) => repo === null || name === repo;
    const [sharing, shared] = await Promise.all([
      this.sharing(member),
      this.load.taskIds(filters).then((ids) => this.sync.sharedTasks(ids)),
    ]);
    const known = new Map(
      shared
        .filter((task) => inScope(task.repoName))
        .map((task) => [task.id, task]),
    );
    const ofTasks = { ...filters, names: [...known.keys()] };
    const ofRepos = {
      ...filters,
      repoOfTask: new Map(
        [...known.values()].map((task) => [task.id, task.repoName]),
      ),
    };
    const [tasks, repos, versions, commits] = await Promise.all([
      this.load.ofTasks(ofTasks),
      this.load.ofRepos(ofRepos),
      this.load.byVersion(ofRepos),
      this.load.byCommit(ofTasks),
    ]);
    return {
      sharing,
      tasks: tasks
        .toSorted(heaviestFirst)
        .slice(0, LOAD_ROWS_SHOWN)
        .flatMap((row) => {
          const task = known.get(row.key);
          return task === undefined
            ? []
            : {
                taskId: task.id,
                title: task.title,
                repo: task.repoName,
                ...figuresOf(row),
              };
        }),
      repos: repos
        .toSorted(heaviestFirst)
        .map((row) => ({ repo: row.key, ...figuresOf(row) })),
      byVersion: versions.toSorted(latestFirst).map((row) => ({
        version: row.key,
        hours: row.hours,
        ...figuresOf(row),
      })),
      byCommit: commits
        .toSorted(latestFirst)
        .slice(0, LOAD_ROWS_SHOWN)
        .map((row) => ({
          commit: row.key,
          hours: row.hours,
          ...figuresOf(row),
          lastSeenAt: row.lastHour,
        })),
    };
  }

  private async sharing(memberId: string | null): Promise<MemberLoadSharing[]> {
    const [members, devices, lastHours] = await Promise.all([
      this.accounts.directory(),
      this.load.deviceSharing(),
      this.load.lastHours(),
    ]);
    const connected = await this.accounts.signedInDevices(
      devices.map(({ deviceId }) => deviceId),
    );
    const answers = Map.groupBy(
      devices.filter(({ deviceId }) => connected.has(deviceId)),
      (device) => device.memberId,
    );
    return members
      .filter(({ id }) => memberId === null || id === memberId)
      .map(({ id, name }) => ({
        memberId: id,
        name,
        state: stateOf((answers.get(id) ?? []).map(({ shares }) => shares)),
        lastHour: lastHours.get(id) ?? null,
      }));
  }
}
