import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import type { CreateTaskProps } from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskOrderDomainService } from "@repo/core/modules/task/domain/services/task-order/task-order.domain-service";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import {
  type LockedCopiesProvider,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface CreateTaskOptions {
  lockedCopies?: LockedCopiesProvider;
}

@Injectable()
export class TaskCreationService {
  readonly #mapper = new TaskMapper();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly preferences: PreferenceService,
    private readonly taskOrder: TaskOrderDomainService,
    private readonly clock: ClockService,
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task" });
  }

  public async create(
    props: CreateTaskProps,
    options: CreateTaskOptions,
  ): Promise<CreateTaskResponseDto> {
    const at = this.clock.now();
    const repo = await this.repos.get(props.repoId);
    const [ownership, attached, repoRemote, launch] = await Promise.all([
      this.preferences.writeIdentity(at, props.orgId),
      this.preferences.attachedOrganisations(),
      this.repos.remoteOf(repo),
      this.flows.expand({
        repoId: repo.id,
        prompt: props.prompt,
        choices: props.session,
        inputs: props.inputs,
      }),
    ]);
    const prompt = launch?.title ?? props.prompt;
    if ((await this.tasks.getById(props.id)) !== null) {
      throw new ArgumentInvalidException("a task already has this id");
    }
    const existing = await this.tasks.findAll();
    const task = TaskAggregate.create({
      id: props.id,
      prompt,
      repoName: repo.name,
      repoRemote,
      position: this.taskOrder.top(
        existing.map((known) => ({
          id: known.id,
          pinned: known.pinned,
          position: known.position,
        })),
      ),
      ownership,
      at,
    });
    const newSession = { ...props.session, taskId: task.id, prompt };
    const { session, flowStep } =
      launch === null
        ? { session: await this.sessions.create(newSession), flowStep: null }
        : await this.flows.createSession(newSession, launch);
    const worktree = await this.worktrees.create(
      {
        taskId: task.id,
        repoId: repo.id,
        repoRoot: repo.root,
        repoName: repo.name,
        title: task.title,
        prompt,
        ...options,
      },
      () => this.tasks.save(task),
    );
    this.repos.fetchBase(repo);
    const kept =
      worktree.branch === null
        ? task
        : await this.keptOnBranch(task, { branch: worktree.branch, at });
    return {
      ...this.#mapper.toResponse(kept, {
        orgId: TaskAggregate.spaceOf(kept.orgId, attached),
        worktree,
        sessions: session === null ? [] : [session],
      }),
      flowStep,
    };
  }

  private async keptOnBranch(
    task: TaskAggregate,
    { branch, at }: { branch: string; at: Date },
  ): Promise<TaskAggregate> {
    try {
      const stored = (await this.tasks.getById(task.id)) ?? task;
      stored.onBranch(branch, at);
      await this.tasks.save(stored);
      return stored;
    } catch (error) {
      this.logger.error("the branch of a new task could not be kept", {
        err: error,
      });
      return task;
    }
  }
}
