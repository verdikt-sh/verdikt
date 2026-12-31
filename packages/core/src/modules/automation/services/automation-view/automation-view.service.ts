import { Inject, Injectable } from "@nestjs/common";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";
import type {
  AutomationResponseDto,
  TriggerReadingResponseDto,
} from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import type { RunOfTaskResponseDto } from "@repo/core/modules/automation/queries/list-runs-of-tasks/list-runs-of-tasks.response.dto";
import { AutomationCheckService } from "@repo/core/modules/automation/services/automation-check/automation-check.service";
import { OccurrenceViewService } from "@repo/core/modules/automation/services/occurrence-view/occurrence-view.service";
import { ScheduleService } from "@repo/core/modules/automation/services/schedule/schedule.service";
import { TriggerViewService } from "@repo/core/modules/automation/services/trigger-view/trigger-view.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FlowSecretService,
  type KeptInputs,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TaskService } from "@repo/core/modules/task/task.service";

const QUEUED_RUNS_SHOWN = 100;

interface Surroundings {
  runs: Runs | null;
  roots: ReadonlyMap<string, string>;
  kept: KeptInputs | null;
  reading: TriggerReadingResponseDto | null;
}

interface Runs {
  last: OccurrenceResponseDto | null;
  visible: OccurrenceResponseDto[];
}

@Injectable()
export class AutomationViewService {
  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly views: OccurrenceViewService,
    private readonly triggers: TriggerViewService,
    private readonly checks: AutomationCheckService,
    private readonly tasks: TaskService,
    private readonly preferences: PreferenceService,
    private readonly repos: RepoService,
    private readonly schedule: ScheduleService,
    private readonly flows: FlowService,
    private readonly flowSecrets: FlowSecretService,
    private readonly clock: ClockService,
  ) {}

  public async list(orgId: string | null): Promise<AutomationResponseDto[]> {
    const [automations, attached] = await Promise.all([
      this.automations.findAll(),
      this.preferences.attachedOrganisations(),
    ]);
    const shown = automations.filter(
      (automation) => this.tasks.spaceOf(automation.orgId, attached) === orgId,
    );
    if (shown.length === 0) {
      return [];
    }
    const [runs, roots, readings] = await Promise.all([
      this.runsOf(new Set(shown.map(({ id }) => id))),
      this.rootsOfRepos(),
      this.triggers.readingsOf(shown),
    ]);
    return Promise.all(
      shown.map(async (automation) =>
        this.viewOf(automation, {
          runs: runs.get(automation.id) ?? null,
          roots,
          kept: await this.keptOf(automation),
          reading: readings.get(automation.id) ?? null,
        }),
      ),
    );
  }

  public async get(id: string): Promise<AutomationDetailResponseDto | null> {
    const automation = await this.automations.getById(id);
    if (automation === null || automation.isDeleted()) {
      return null;
    }
    const { inputs } = automation;
    const [runs, roots, kept, needsEvent, readings, askedEvents, queued] =
      await Promise.all([
        this.runsOf(new Set([id])),
        this.rootsOfRepos(),
        this.keptOf(automation),
        this.checks.needsEvent(automation),
        this.triggers.readingsOf([automation]),
        this.triggers.askedEvents(id),
        this.occurrences.findQueuedOf(id, { limit: QUEUED_RUNS_SHOWN }),
      ]);
    return {
      ...this.viewOf(automation, {
        runs: runs.get(id) ?? null,
        roots,
        kept,
        reading: readings.get(id) ?? null,
      }),
      launchText: automation.launchText,
      inputs: inputs.values,
      agent: automation.agent,
      secretInputs: inputs.secrets.map((name) => ({
        name,
        kept: kept?.state === "kept" && name in kept.values,
      })),
      needsEvent,
      askedEvents,
      queued: await this.views.of(queued),
    };
  }

  public async runsOfTasks(
    taskIds: readonly string[],
  ): Promise<RunOfTaskResponseDto[]> {
    const [found, automations] = await Promise.all([
      this.occurrences.findOfTasks(taskIds),
      this.automations.findAll(),
    ]);
    const titles = await this.triggers.titlesOf(found);
    const names = new Map(automations.map(({ id, name }) => [id, name]));
    return found.map((occurrence) => ({
      taskId: occurrence.taskId,
      occurrenceId: occurrence.id,
      automationId: occurrence.automationId,
      automationName:
        names.get(occurrence.automationId) ?? occurrence.automationName,
      eventTitle: titles.get(occurrence.eventId ?? "") ?? null,
      namedAt: occurrence.namedAt,
      automationRemoved: !names.has(occurrence.automationId),
    }));
  }

  private async keptOf({
    id,
    inputs,
  }: AutomationAggregate): Promise<KeptInputs | null> {
    return inputs.secrets.length === 0 ? null : this.flowSecrets.keptInputs(id);
  }

  private async rootsOfRepos(): Promise<Map<string, string>> {
    const repos = await this.repos.connected();
    return new Map(repos.map(({ id, root }) => [id, root]));
  }

  private async runsOf(ids: ReadonlySet<string>): Promise<Map<string, Runs>> {
    const [last, notStarted, live] = await Promise.all([
      this.occurrences.findLastOfEach(),
      this.occurrences.findNotStarted(),
      this.tasks.liveIds(),
    ]);
    const started = await this.occurrences.findOfTasks(live);
    const visible = [
      ...notStarted,
      ...started.filter(({ state }) => state === "started"),
    ].filter(({ automationId }) => ids.has(automationId));
    const lastIds = new Set(last.map(({ id }) => id));
    const visibleIds = new Set(visible.map(({ id }) => id));
    const read = await this.views.of([
      ...visible,
      ...last.filter(
        ({ id, automationId }) => ids.has(automationId) && !visibleIds.has(id),
      ),
    ]);
    const byAutomation = Map.groupBy(read, ({ automationId }) => automationId);
    return new Map(
      [...byAutomation].map(([automationId, runs]) => [
        automationId,
        {
          last: runs.find(({ id }) => lastIds.has(id)) ?? null,
          visible: runs
            .filter(({ id }) => visibleIds.has(id))
            .toSorted(
              (a, b) =>
                b.namedAt.getTime() - a.namedAt.getTime() ||
                (a.id < b.id ? 1 : -1),
            ),
        },
      ]),
    );
  }

  private viewOf(
    automation: AutomationAggregate,
    { runs, roots, kept, reading }: Surroundings,
  ): AutomationResponseDto {
    const { flow, repo, starts, cron, pause, runsHere } = automation;
    const enabled = runsHere && automation.enabled;
    const repoPath = repo.id === null ? null : (roots.get(repo.id) ?? null);
    const [next = null] =
      enabled && pause === null && cron !== null
        ? this.schedule.next(cron, { after: this.clock.now(), count: 1 })
        : [];
    return {
      id: automation.id,
      name: automation.name,
      flow: {
        id:
          flow.level === "project" && repoPath === null
            ? null
            : this.flows.idOf({
                ...flow,
                repoPath: flow.level === "project" ? repoPath : null,
              }),
        level: flow.level,
        name: flow.name,
      },
      repo,
      starts,
      enabled,
      pause,
      nextRunAt: next,
      runsHere,
      repoMissing: repoPath === null,
      missingSecrets:
        kept?.state === "kept"
          ? automation.inputs.secrets.filter((name) => !(name in kept.values))
          : [],
      reading,
      lastRun: runs?.last ?? null,
      runs: runs?.visible ?? [],
    };
  }
}
