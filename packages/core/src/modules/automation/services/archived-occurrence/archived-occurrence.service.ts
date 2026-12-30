import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import { isRead, type SpaceRead } from "@repo/core/libs/space/space-read";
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
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  type ArchivedRunSource,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { isRunFound } from "@repo/sdk/automation-title";

export interface ArchivedAutomationsInput {
  search: string;
  space: SpaceRead;
}

export interface ArchivedRunsInput {
  automationId: string;
  orgId: string | null;
  search: string;
  skip: number;
  limit: number;
}

interface StartedRun {
  id: string;
  automationId: string;
  orgId: string;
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
    private readonly preferences: PreferenceService,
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
        .where("automation_occurrence.state", "=", "started")
        .where("automation_occurrence.task_id", "in", ids)
        .execute(),
    );
    return new Set(rows.map(({ task_id: taskId }) => taskId));
  }

  public async automations({
    search,
    space,
  }: ArchivedAutomationsInput): Promise<ListArchivedAutomationsResponseDto> {
    const [every, started, archived, attached] = await Promise.all([
      this.db
        .selectFrom("automation")
        .select([
          "id",
          "org_id",
          "name",
          "flow_name",
          "repo_name",
          "deleted_at",
        ])
        .orderBy("created_at")
        .orderBy("id")
        .execute(),
      this.startedRuns(null),
      this.tasks.archivedDocumentCounts(),
      this.preferences.attachedOrganisations(),
    ]);
    const automations = every.flatMap((automation) => {
      const orgId = this.tasks.spaceOf(automation.org_id, attached);
      return isRead(space, orgId) ? [{ ...automation, orgId }] : [];
    });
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
              orgId: automation.orgId,
            },
          ];
    });
    return { search, automations: listed };
  }

  public async runs({
    automationId,
    orgId,
    search,
    skip,
    limit,
  }: ArchivedRunsInput): Promise<ArchivedRunResponseDto[]> {
    const [started, archived, attached] = await Promise.all([
      this.startedRuns(automationId),
      this.tasks.archivedDocumentCounts(),
      this.preferences.attachedOrganisations(),
    ]);
    const page = started
      .filter(
        (run) =>
          this.tasks.spaceOf(run.orgId, attached) === orgId &&
          archived.has(run.taskId) &&
          isRunFound(run.namedAt, search),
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
      .innerJoin(
        "automation",
        "automation.id",
        "automation_occurrence.automation_id",
      )
      .select([
        "automation_occurrence.id",
        "automation_occurrence.automation_id",
        "automation_occurrence.task_id",
        "automation_occurrence.named_at",
        "automation.org_id",
      ])
      .where("automation_occurrence.state", "=", "started")
      .$if(automationId !== null, (query) =>
        query.where(
          "automation_occurrence.automation_id",
          "=",
          automationId ?? "",
        ),
      )
      .orderBy("automation_occurrence.named_at", "desc")
      .orderBy("automation_occurrence.id")
      .execute();
    return rows.map((row) => ({
      id: row.id,
      automationId: row.automation_id,
      orgId: row.org_id,
      taskId: row.task_id,
      namedAt: row.named_at,
    }));
  }
}
