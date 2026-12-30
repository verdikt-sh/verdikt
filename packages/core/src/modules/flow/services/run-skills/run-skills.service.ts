import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { TaskRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/task-run-changed.event";
import type { FlowSnapshot } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type FrozenSkillsPlugin,
  SkillService,
  type SkillVersion,
} from "@repo/core/modules/skill/skill.service";

const RUNS_AT_ONCE = 50;

@Injectable()
@EventsHandler(TaskRunChangedEvent)
export class RunSkillsService
  implements
    OnApplicationBootstrap,
    BeforeApplicationShutdown,
    IEventHandler<TaskRunChangedEvent>
{
  private readonly logger: LoggerPort;
  private readonly opened = new Map<string, string>();
  private forgetting: Promise<void> = Promise.resolve();
  private closed = false;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly skills: SkillService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "run-skills" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      const unfinished = await this.runs.unfinished();
      for (const { id, taskId } of unfinished) {
        this.opened.set(id, taskId);
      }
      await this.skills.keepOpenVersions(new Set(this.opened.keys()));
    } catch (error) {
      this.logger.warn("the skills of ended runs could not be taken away", {
        err: error,
      });
    }
    this.forgetting = this.forgetUnused();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    await this.forgetting;
  }

  public async forgetUnused(): Promise<void> {
    try {
      await this.skills.keepOnlyVersions(() => this.digestsInUse());
    } catch (error) {
      this.logger.warn("the skills no run needs could not be cleaned", {
        err: error,
      });
    }
  }

  public async handle({ taskId }: TaskRunChangedEvent): Promise<void> {
    const ofTask = [...this.opened].filter(([, owner]) => owner === taskId);
    for (const [runId] of ofTask) {
      try {
        const run = await this.runs.getById(runId);
        if (run === null || run.isOver()) {
          this.opened.delete(runId);
          await this.skills.closeVersions(runId);
        }
      } catch (error) {
        this.logger.warn("the skills of a run could not be taken away", {
          runId,
          err: error,
        });
      }
    }
  }

  public async pluginOf(
    run: FlowRunAggregate,
    skill: string,
  ): Promise<FrozenSkillsPlugin | null> {
    const versions = run.snapshot.skillVersions;
    if (run.isOver()) {
      return null;
    }
    if (versions.length === 0) {
      return this.skills.keptPlugin(skill);
    }
    this.opened.set(run.id, run.taskId);
    return this.skills.openVersions({ id: run.id, skills: versions });
  }

  public async fileOf(
    run: FlowRunAggregate,
    skill: string,
  ): Promise<string | null> {
    const plugin = await this.pluginOf(run, skill);
    return plugin === null ? null : this.skills.versionFile(plugin, skill);
  }

  private async digestsInUse(): Promise<ReadonlySet<string> | null> {
    const digests = new Set<string>();
    let last: FlowRunAggregate | null = null;
    do {
      const page = await this.runs.recordedAfter({
        id: last?.id ?? "",
        count: RUNS_AT_ONCE,
      });
      for (const { snapshot } of page) {
        for (const { digest } of this.versionsIn(snapshot)) {
          digests.add(digest);
        }
      }
      last = page.at(-1) ?? null;
      await eventLoopTurn();
    } while (last !== null && !this.closed);
    return last === null ? digests : null;
  }

  private versionsIn({ skillVersions, steps }: FlowSnapshot): SkillVersion[] {
    return [
      ...skillVersions,
      ...steps.flatMap((step) =>
        step.kind === "flow" ? step.flow.skillVersions : [],
      ),
    ];
  }
}
