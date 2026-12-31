import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { ListArchivedAutomationsResponseDto } from "@repo/core/modules/automation/queries/list-archived-automations/list-archived-automations.response.dto";
import type { ArchivedRunResponseDto } from "@repo/core/modules/automation/queries/list-archived-runs/list-archived-runs.response.dto";
import { OccurrenceViewService } from "@repo/core/modules/automation/services/occurrence-view/occurrence-view.service";
import {
  type ArchivedRunSource,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { isRunFound } from "@repo/sdk/automation-title";

export interface ArchivedRunsInput {
  automationId: string;
  search: string;
  skip: number;
  limit: number;
}

interface StartedRun {
  id: string;
  automationId: string;
  taskId: string;
  namedAt: Date;
}

@Injectable()
export class ArchivedOccurrenceService
  implements ArchivedRunSource, OnModuleInit
{
  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly views: OccurrenceViewService,
    private readonly tasks: TaskService,
  ) {}

  public onModuleInit(): void {
    this.tasks.listRunsApartWith(this);
  }

  public async runsAmong(
    taskIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const rows = await readList(taskIds, (ids) =>
      this.db
        .selectFrom("automation_occurrence")
        .innerJoin(
          "automation",
          "automation.id",
          "automation_occurrence.automation_id",
        )
        .select("automation_occurrence.task_id")
        .where("automation_occurrence.state", "in", ["starting", "started"])
        .where("automation_occurrence.task_id", "in", ids)
        .execute(),
    );
    return new Set(rows.map(({ task_id: taskId }) => taskId));
  }

  public async automations(
    search: string,
  ): Promise<ListArchivedAutomationsResponseDto> {
    const [automations, started, archived] = await Promise.all([
      this.db
        .selectFrom("automation")
        .select(["id", "name", "flow_name", "repo_name", "deleted_at"])
        .orderBy("created_at")
        .orderBy("id")
        .execute(),
      this.startedRuns(null),
      this.tasks.archivedDocumentCounts(),
    ]);
    const runsOf = Map.groupBy(
      started.filter(({ taskId }) => archived.has(taskId)),
      ({ automationId }) => automationId,
    );
    const listed = automations.flatMap((automation) => {
      const runs = runsOf.get(automation.id) ?? [];
      const [last] = runs;
      return last === undefined
        ? []
        : [
            {
              automationId: automation.id,
              name: automation.name,
              flowName: automation.flow_name,
              repoName: automation.repo_name,
              removed: automation.deleted_at !== null,
              runs: runs.length,
              runsFound: runs.filter((run) => isRunFound(run.namedAt, search))
                .length,
              lastRunAt: last.namedAt,
            },
          ];
    });
    return { search, automations: listed };
  }

  public async runs({
    automationId,
    search,
    skip,
    limit,
  }: ArchivedRunsInput): Promise<ArchivedRunResponseDto[]> {
    const [started, archived] = await Promise.all([
      this.startedRuns(automationId),
      this.tasks.archivedDocumentCounts(),
    ]);
    const page = started
      .filter(
        (run) => archived.has(run.taskId) && isRunFound(run.namedAt, search),
      )
      .slice(skip, skip + limit);
    const found = await this.occurrences.findOfTasks(
      page.map(({ taskId }) => taskId),
    );
    const views = new Map(
      (await this.views.of(found)).map((view) => [view.id, view]),
    );
    return page.flatMap(({ id, taskId }) => {
      const occurrence = views.get(id);
      return occurrence === undefined
        ? []
        : [{ occurrence, documentCount: archived.get(taskId) ?? null }];
    });
  }

  private async startedRuns(
    automationId: string | null,
  ): Promise<StartedRun[]> {
    const rows = await this.db
      .selectFrom("automation_occurrence")
      .select(["id", "automation_id", "task_id", "named_at"])
      .where("state", "=", "started")
      .$if(automationId !== null, (query) =>
        query.where("automation_id", "=", automationId ?? ""),
      )
      .orderBy("named_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return rows.map((row) => ({
      id: row.id,
      automationId: row.automation_id,
      taskId: row.task_id,
      namedAt: row.named_at,
    }));
  }
}
