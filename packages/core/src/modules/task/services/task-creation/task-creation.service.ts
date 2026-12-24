import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type FlowLaunch,
  FlowService,
  type StepTarget,
} from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import {
  SessionService,
  type SessionView,
} from "@repo/core/modules/session/session.service";
import type { ChangeFlowProps } from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import type { CreateTaskProps } from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import type { NewFlowProps } from "@repo/core/modules/task/commands/new-flow/new-flow.command";
import type { NewFlowTaskResponseDto } from "@repo/core/modules/task/commands/new-flow/new-flow.response.dto";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskOrderDomainService } from "@repo/core/modules/task/domain/services/task-order/task-order.domain-service";
import { TaskTitleDomainService } from "@repo/core/modules/task/domain/services/task-title/task-title.domain-service";
import {
  flowChangePrompt,
  flowChangeTitle,
} from "@repo/core/modules/task/domain/task/flow-change.catalog";
import {
  flowNewPrompt,
  flowNewTitle,
} from "@repo/core/modules/task/domain/task/flow-new.catalog";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import {
  type LockedCopiesProvider,
  WorktreeService,
  type WorktreeRetryPlan,
  type WorktreeRetryRead,
  type WorktreeView,
} from "@repo/core/modules/worktree/worktree.service";

export interface CreateTaskOptions {
  lockedCopies?: LockedCopiesProvider;
}

interface TaskCreation {
  props: CreateTaskProps;
  options: CreateTaskOptions;
  repo: RepoView;
  launch: FlowLaunch | null;
}

interface TaskStart {
  id: string;
  orgId: string | null;
  repo: RepoView;
  title: string;
  numbered: boolean;
}

interface StartedTask {
  task: TaskAggregate;
  attached: ReadonlySet<string>;
  at: Date;
}

interface TaskFinish {
  repo: RepoView;
  worktree: WorktreeView;
  session: SessionView | null;
  flowStep: StepTarget | null;
}

const TITLING = "titling";

@Injectable()
export class TaskCreationService {
  readonly #mapper = new TaskMapper();
  readonly #titling = new KeyedQueue();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly preferences: PreferenceService,
    private readonly taskOrder: TaskOrderDomainService,
    private readonly taskTitles: TaskTitleDomainService,
    private readonly clock: ClockService,
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
    @Inject(TASK_LIST) private readonly list: TaskListPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task" });
  }

  public async create(
    props: CreateTaskProps,
    options: CreateTaskOptions,
  ): Promise<CreateTaskResponseDto> {
    const repo = await this.repos.get(props.repoId);
    const launch = await this.flows.expand({
      repoId: repo.id,
      prompt: props.prompt,
      choices: props.session,
      inputs: props.inputs,
      from: props.from,
      taskId: null,
    });
    const creation = { props, options, repo, launch };
    return (launch?.taskTitle ?? null) === null
      ? this.createdFrom(creation, () => undefined)
      : this.inTurn((saved) => this.createdFrom(creation, saved));
  }

  private async inTurn<T>(work: (saved: () => void) => Promise<T>): Promise<T> {
    const { made } = await this.#titling.run(TITLING, async () => {
      const saved = Promise.withResolvers<void>();
      const running = work(saved.resolve);
      await Promise.race([saved.promise, running]);
      return { made: running };
    });
    return made;
  }

  private async createdFrom(
    { props, options, repo, launch }: TaskCreation,
    saved: () => void,
  ): Promise<CreateTaskResponseDto> {
    const prompt = launch?.title ?? props.prompt;
    const flowTitle = launch?.taskTitle ?? null;
    const started = await this.started({
      ...props,
      repo,
      title: flowTitle ?? prompt,
      numbered: flowTitle !== null,
    });
    const { task } = started;
    const newSession = { ...props.session, taskId: task.id, prompt };
    const { session, flowStep } =
      launch === null
        ? { session: await this.sessions.create(newSession), flowStep: null }
        : await this.flows.createSession(newSession, launch);
    const keepTask = async () => {
      await this.tasks.save(task);
      saved();
    };
    const place = { taskId: task.id, repoId: repo.id, repoRoot: repo.root };
    const worktree =
      launch?.onCheckout === true
        ? await this.worktrees.onCheckout(
            { ...place, branch: await this.repos.currentBranch(repo) },
            keepTask,
          )
        : await this.worktrees.create(
            {
              ...place,
              repoName: repo.name,
              title: task.title,
              prompt,
              brought: launch === null ? [] : this.flows.broughtIn(launch),
              ...options,
            },
            keepTask,
          );
    return this.finished(started, { repo, worktree, session, flowStep });
  }

  public async changeFlow(
    props: ChangeFlowProps,
  ): Promise<CreateTaskResponseDto> {
    const target = await this.flows.changeTargetOf(props.flowId);
    const repo = await this.repos.get(target.repoId);
    const branch = await this.repos.currentBranch(repo);
    const started = await this.started({
      ...props,
      repo,
      title: flowChangeTitle({ flow: target.name, request: props.request }),
      numbered: false,
    });
    const { task } = started;
    const session = await this.sessions.create({
      ...props.session,
      taskId: task.id,
      prompt: flowChangePrompt({
        flow: target.name,
        request: props.request,
        flowPath: target.file,
        scripts: target.scripts,
        checkout: repo.root,
        branch,
      }),
    });
    const worktree = await this.onCheckout(task, {
      repo,
      branch,
      record: () =>
        this.flows.flowChangeAsked({
          flowId: props.flowId,
          before: target.before,
          taskId: task.id,
          sessionId: session.id,
        }),
    });
    return this.finished(started, {
      repo,
      worktree,
      session,
      flowStep: null,
    });
  }

  public async newFlow({
    repoId,
    level,
    name,
    from,
    ...props
  }: NewFlowProps): Promise<NewFlowTaskResponseDto> {
    const target = await this.flows.newTargetOf({ repoId, level, name, from });
    const repo = await this.repos.get(repoId);
    const branch = await this.repos.currentBranch(repo);
    const started = await this.started({
      ...props,
      repo,
      title: flowNewTitle({ flow: name, request: props.request }),
      numbered: false,
    });
    const { task } = started;
    const session = await this.sessions.create({
      ...props.session,
      taskId: task.id,
      prompt: flowNewPrompt({
        flow: name,
        request: props.request,
        file: join(target.dir, target.path),
        shown: target.shown,
        dir: target.dir,
        copy: target.copy,
        checkout: repo.root,
        branch,
      }),
    });
    const worktree = await this.onCheckout(task, {
      repo,
      branch,
      record: () =>
        this.flows.newFlowAsked({
          target,
          request: props.request,
          taskId: task.id,
          sessionId: session.id,
        }),
    });
    const created = await this.finished(started, {
      repo,
      worktree,
      session,
      flowStep: null,
    });
    return { ...created, flowId: target.id };
  }

  public async retryWorktree(taskId: string): Promise<void> {
    const { branch } = await this.worktrees.retry(taskId, (read) =>
      this.retryPlanOf(taskId, read),
    );
    if (branch === null) {
      return;
    }
    try {
      await this.list.keepBranch(taskId, branch);
    } catch (error) {
      this.logger.error("the branch of a task could not be kept", {
        err: error,
      });
    }
  }

  private async retryPlanOf(
    taskId: string,
    { repoId, neverMade }: WorktreeRetryRead,
  ): Promise<WorktreeRetryPlan> {
    const task = await this.tasks.getById(taskId);
    if (task === null || task.isArchived()) {
      throw new ArgumentInvalidException("no live task has this id");
    }
    if (neverMade && !(await this.flows.editTaskIds()).has(taskId)) {
      throw new ArgumentInvalidException("no worktree of this task failed");
    }
    const repo =
      repoId === null
        ? await this.repos.onlyMatching({
            remote: task.repoRemote,
            name: task.repoName,
          })
        : await this.repos.get(repoId);
    if (repo === null) {
      throw new ArgumentInvalidException("no one repo is this task's");
    }
    const place = { taskId, repoId: repo.id, repoRoot: repo.root };
    if (neverMade) {
      const branch = await this.repos.currentBranch(repo);
      return { kind: "checkout", input: { ...place, branch } };
    }
    const prompt = await this.sessions.firstPromptOf(taskId);
    return {
      kind: "worktree",
      input: {
        ...place,
        repoName: repo.name,
        title: task.title,
        prompt: prompt ?? task.title,
        brought: await this.flows.broughtOf(taskId),
      },
    };
  }

  private onCheckout(
    task: TaskAggregate,
    {
      repo,
      branch,
      record,
    }: { repo: RepoView; branch: string | null; record: () => Promise<void> },
  ): Promise<WorktreeView> {
    return this.worktrees.onCheckout(
      { taskId: task.id, repoId: repo.id, repoRoot: repo.root, branch },
      async () => {
        await this.tasks.save(task);
        try {
          await record();
        } catch (error) {
          this.logger.error("the flow a new task edits could not be recorded", {
            err: error,
          });
        }
      },
    );
  }

  private async started({
    id,
    orgId,
    repo,
    title,
    numbered,
  }: TaskStart): Promise<StartedTask> {
    const at = this.clock.now();
    const [ownership, attached, repoRemote] = await Promise.all([
      this.preferences.writeIdentity(at, orgId),
      this.preferences.attachedOrganisations(),
      this.repos.remoteOf(repo),
    ]);
    if ((await this.tasks.getById(id)) !== null) {
      throw new ArgumentInvalidException("a task already has this id");
    }
    const [existing, pickedUp] = await Promise.all([
      this.tasks.findAll(),
      numbered ? this.pickedUp.findAll() : [],
    ]);
    const task = TaskAggregate.create({
      id,
      prompt: numbered
        ? this.taskTitles.free(
            title,
            [
              ...existing,
              ...pickedUp.filter((known) => !known.isPutDown()),
            ].map((known) => known.title),
          )
        : title,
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
    return { task, attached, at };
  }

  private async finished(
    { task, attached, at }: StartedTask,
    { repo, worktree, session, flowStep }: TaskFinish,
  ): Promise<CreateTaskResponseDto> {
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
