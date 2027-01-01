import { randomUUID } from "node:crypto";

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  FlowService,
  type SessionPlayView,
} from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import {
  ANNOTATION_REPOSITORY,
  type AnnotationRepositoryPort,
} from "@repo/core/modules/load/database/annotation/annotation.repository.port";
import {
  AnnotationAggregate,
  type AnnotationKind,
} from "@repo/core/modules/load/domain/annotation/annotation.aggregate";
import {
  LoadMachines,
  type PlayedName,
  PlayedNames,
} from "@repo/core/modules/load/domain/load.catalog";
import type {
  LoadContext,
  LoadTask,
} from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ScriptRunStartedEvent } from "@repo/core/modules/script/domain/script-run/script-run-started.event";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { redactText } from "@repo/logging/redact";

type AnnotatedEvent = TaskStateChangedEvent | ScriptRunStartedEvent;

@EventsHandler(TaskStateChangedEvent, ScriptRunStartedEvent)
@Injectable()
export class LoadAnnotationService
  implements IEventHandler<AnnotatedEvent>, OnApplicationBootstrap
{
  private readonly last = new Map<string, string>();

  public constructor(
    @Inject(ANNOTATION_REPOSITORY)
    private readonly annotations: AnnotationRepositoryPort,
    private readonly clock: ClockService,
    private readonly config: CoreConfigService,
    private readonly system: SystemService,
    private readonly git: GitService,
    private readonly flows: FlowService,
    private readonly logger: LoggingService,
  ) {}

  public async onApplicationBootstrap(): Promise<void> {
    await this.annotate({
      taskId: null,
      kind: "version",
      value: this.config.getAppVersion(),
    });
    await this.write(
      AnnotationAggregate.writeMachine({
        id: randomUUID(),
        at: this.clock.now(),
        machine: LoadMachines.of(this.system.machine()),
      }),
    );
  }

  public async trim(before: Date): Promise<void> {
    await this.annotations.deleteBefore(before);
  }

  public async handle(event: AnnotatedEvent): Promise<void> {
    await (event instanceof TaskStateChangedEvent
      ? this.annotate({
          taskId: event.taskId,
          kind: "turn",
          value: event.state,
        })
      : this.annotate({
          taskId: event.taskId,
          kind: "script",
          value: `${event.script} ${event.fingerprint}`,
        }));
  }

  public async dockerChanged(reachable: boolean): Promise<void> {
    await this.annotate({
      taskId: null,
      kind: "docker",
      value: reachable ? "reachable" : "unreachable",
    });
  }

  public async atFlush(context: LoadContext): Promise<void> {
    const [heads, plays] = await Promise.all([
      this.headsOf(context.tasks),
      this.playsIn(context),
    ]);
    await Promise.all(
      context.tasks.map(async (task) => {
        await this.atFlushOf(task, {
          head: heads.get(task.worktreePath) ?? null,
          plays: plays.get(task.taskId) ?? [],
        });
      }),
    );
  }

  private async playsIn({
    tasks,
    sessionTask,
  }: LoadContext): Promise<Map<string, SessionPlayView[]>> {
    const on = new Set(tasks.map(({ taskId }) => taskId));
    const sessions = [...sessionTask].filter(([, taskId]) => on.has(taskId));
    const plays = await this.flows.playsOf(sessions.map(([id]) => id));
    const byTask = Map.groupBy(sessions, ([, taskId]) => taskId);
    return new Map(
      [...byTask].map(([taskId, ofTask]) => [
        taskId,
        ofTask.flatMap(([id]) => plays.get(id) ?? []),
      ]),
    );
  }

  private async headsOf(
    tasks: readonly LoadTask[],
  ): Promise<Map<string, string | null>> {
    const byRepo = Map.groupBy(tasks, ({ repoId }) => repoId);
    const heads = await Promise.all(
      [...byRepo.values()].map((ofRepo) =>
        this.headsIn([...new Set(ofRepo.map((task) => task.worktreePath))]),
      ),
    );
    return new Map(heads.flat());
  }

  private async headsIn(
    paths: readonly string[],
  ): Promise<[string, string | null][]> {
    const [first, ...others] = paths;
    const entries =
      first === undefined || others.length === 0
        ? null
        : await this.git.worktrees(first);
    const known = new Map(
      (entries ?? [])
        .filter(({ prunable }) => !prunable)
        .map(({ path, head }) => [path, head]),
    );
    return Promise.all(
      paths.map(async (path): Promise<[string, string | null]> => [
        path,
        known.get(path) ?? (await this.git.head(path)),
      ]),
    );
  }

  private async atFlushOf(
    task: LoadTask,
    { head, plays }: { head: string | null; plays: readonly SessionPlayView[] },
  ): Promise<void> {
    const live = plays.filter(({ done, next }) => !done && next === null);
    if (head !== null) {
      await this.annotate({
        taskId: task.taskId,
        kind: "commit",
        value:
          task.branch === null ? head : `${head} ${redactText(task.branch)}`,
      });
    }
    await this.annotateList({
      taskId: task.taskId,
      kind: "skill",
      played: live.flatMap(({ skill, skillPersonal }) =>
        skill === null ? [] : [{ name: skill, isPersonal: skillPersonal }],
      ),
    });
    await this.annotateList({
      taskId: task.taskId,
      kind: "flow",
      played: live.map(({ flowName, flowPersonal }) => ({
        name: flowName,
        isPersonal: flowPersonal,
      })),
    });
  }

  private async annotateList({
    taskId,
    kind,
    played,
  }: {
    taskId: string;
    kind: AnnotationKind;
    played: readonly PlayedName[];
  }): Promise<void> {
    await this.annotate({
      taskId,
      kind,
      value: redactText(PlayedNames.listed(played)),
    });
  }

  private async annotate({
    taskId,
    kind,
    value,
  }: {
    taskId: string | null;
    kind: AnnotationKind;
    value: string;
  }): Promise<void> {
    const key = `${taskId ?? ""}:${kind}`;
    if (this.last.get(key) === value) {
      return;
    }
    const written = await this.write(
      AnnotationAggregate.write({
        id: randomUUID(),
        at: this.clock.now(),
        taskId,
        kind,
        value,
      }),
    );
    if (written) {
      this.last.set(key, value);
    }
  }

  private async write(annotation: AnnotationAggregate): Promise<boolean> {
    try {
      await this.annotations.save(annotation);
      return true;
    } catch (error) {
      this.logger.warn("a load annotation could not be written", {
        err: error,
        kind: annotation.kind,
      });
      return false;
    }
  }
}
