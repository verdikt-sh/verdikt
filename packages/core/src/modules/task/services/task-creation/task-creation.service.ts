import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { titleOf } from "@repo/core/libs/text/title";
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
import type { CreateTaskProps } from "@repo/core/modules/task/commands/create-task/create-task.command";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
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
import { PERSONAL_PLACE } from "@repo/core/modules/task/domain/task/flow-conversation.catalog";
import { TaskLabelsAskedEvent } from "@repo/core/modules/task/domain/task/task-labels-asked.event";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskLabelRefusedException } from "@repo/core/modules/task/domain/task/task.exceptions";
import { TaskMapper } from "@repo/core/modules/task/mappers/task.mapper";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import { TaskOrganisationService } from "@repo/core/modules/task/services/task-organisation/task-organisation.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import {
  type LockedCopiesProvider,
  WorktreeService,
  type WorktreeRetryPlan,
  type WorktreeRetryRead,
  type WorktreeView,
} from "@repo/core/modules/worktree/worktree.service";
import { type Label, LABEL_REFUSALS, readLabelParts } from "@repo/sdk/label";

export interface CreateTaskOptions {
  title?: string;
  lockedCopies?: LockedCopiesProvider;
  startFetched?: boolean;
}

interface TaskCreation {
  props: CreateTaskProps;
  labels: readonly Label[];
  options: Omit<CreateTaskOptions, "title">;
  givenTitle: string | null;
  repo: RepoView;
  launch: FlowLaunch | null;
}

interface TaskStart {
  id: string;
  orgId: string | null;
  repo: RepoView | null;
  title: string;
  numbered: boolean;
}

interface StartedTask {
  task: TaskAggregate;
  attached: ReadonlySet<string>;
}

interface TaskFinish {
  repo: RepoView | null;
  worktree: WorktreeView;
  session: SessionView | null;
  flowStep: StepTarget | null;
}

export interface ConversationOpening {
  repoId: string | null;
  dir: string;
  title: string;
  promptOn: (branch: string | null) => string;
  begin: (place: { taskId: string; sessionId: string }) => Promise<void>;
}

const TITLING = "titling";

function readOrRefuse(label: Label): Label {
  const read = readLabelParts(label);
  if (read.kind === "refused") {
    throw new TaskLabelRefusedException(LABEL_REFUSALS[read.reason], {
      metadata: { reason: read.reason },
    });
  }
  return read.label;
}

@Injectable()
export class TaskCreationService {
  readonly #mapper = new TaskMapper();
  readonly #titling = new KeyedQueue();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    private readonly organisations: TaskOrganisationService,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly preferences: PreferenceService,
    private readonly taskOrder: TaskOrderDomainService,
    private readonly taskTitles: TaskTitleDomainService,
    private readonly clock: ClockService,
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
    private readonly tools: ToolService,
    @Inject(TASK_LIST) private readonly list: TaskListPort,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task" });
  }

  public async create(
    props: CreateTaskProps,
    { title, ...options }: CreateTaskOptions,
  ): Promise<CreateTaskResponseDto> {
    const labels = props.labels.map((label) => readOrRefuse(label));
    const repo = await this.repos.get(props.repoId);
    const { startRef } = props;
    if (startRef !== null) {
      await this.repos.startAt({ root: repo.root, ref: startRef });
    }
    const launch = await this.flows.expand({
      repoId: repo.id,
      prompt: props.prompt,
      choices: props.session,
      stepsAgent: props.stepsAgent,
      inputs: props.inputs,
      from: props.from,
      startRef,
      taskId: null,
    });
    const givenTitle = titleOf(title ?? "") || null;
    const creation = { props, labels, options, givenTitle, repo, launch };
    return givenTitle !== null || (launch?.taskTitle ?? null) === null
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
    {
      props,
      labels,
      options: { startFetched = false, ...options },
      givenTitle,
      repo,
      launch,
    }: TaskCreation,
    saved: () => void,
  ): Promise<CreateTaskResponseDto> {
    const { startRef } = props;
    const prompt = launch?.title ?? props.prompt;
    const flowTitle = launch?.taskTitle ?? null;
    const [started, start] = await Promise.all([
      this.started({
        ...props,
        repo,
        title: givenTitle ?? flowTitle ?? prompt,
        numbered: givenTitle === null && flowTitle !== null,
      }),
      launch === null || launch.onCheckout
        ? null
        : this.repos.startNameOf({ root: repo.root, ref: startRef }),
    ]);
    const { task } = started;
    if (launch === null) {
      await this.tools.leaveOut({
        taskId: task.id,
        names: props.withoutTools,
        broughtBack: [],
      });
    }
    const newSession = {
      ...props.session,
      taskId: task.id,
      prompt,
      taskTitled: givenTitle !== null,
    };
    const { session, flowStep } =
      launch === null
        ? { session: await this.sessions.create(newSession), flowStep: null }
        : await this.flows.createSession(newSession, {
            launch,
            withoutTools: props.withoutTools,
            askToolsOf: props.askToolsOf,
          });
    const flow = launch === null ? null : this.flows.startLabelsOf(launch);
    const keepTask = async () => {
      await this.organisations.saveNew(task, props.orgId);
      saved();
      if (labels.length > 0 || flow !== null) {
        this.events.publish(
          new TaskLabelsAskedEvent({ taskId: task.id, labels, flow }),
        );
      }
    };
    const place = {
      taskId: task.id,
      repoId: repo.id,
      startRef,
      beforeUse: (folder: string) =>
        this.flows.toolsCompared({ taskId: task.id, folder }),
    };
    const worktree =
      launch?.onCheckout === true
        ? await this.worktrees.onCheckout(
            {
              ...place,
              folder: repo.root,
              branch: await this.repos.currentBranch(repo),
            },
            keepTask,
          )
        : await this.worktrees.create(
            {
              ...place,
              repoRoot: repo.root,
              repoName: repo.name,
              title: task.title,
              prompt,
              launchNote:
                launch === null
                  ? null
                  : this.flows.launchNote({
                      title: task.title,
                      start,
                      flow: launch.flow,
                    }),
              refresh: async () => {
                if (!startFetched) {
                  await this.repos.freshStart(repo, startRef);
                }
              },
              brought: launch === null ? [] : this.flows.broughtIn(launch),
              ...options,
            },
            keepTask,
          );
    return this.finished(started, { repo, worktree, session, flowStep });
  }

  public async startConversation(
    props: Pick<CreateTaskProps, "id" | "session">,
    { repoId, dir, title, promptOn, begin }: ConversationOpening,
  ): Promise<CreateTaskResponseDto> {
    const repo = repoId === null ? null : await this.repos.get(repoId);
    const branch = repo === null ? null : await this.repos.currentBranch(repo);
    if (repo === null) {
      await this.flows.conversationFolderReady({ dir });
    }
    const started = await this.started({
      id: props.id,
      orgId: null,
      repo,
      title,
      numbered: false,
    });
    const { task } = started;
    const session = await this.sessions.create({
      ...props.session,
      taskId: task.id,
      prompt: promptOn(branch),
    });
    const worktree = await this.worktrees.onCheckout(
      {
        taskId: task.id,
        repoId: repo?.id ?? null,
        folder: dir,
        branch,
      },
      async () => {
        await begin({ taskId: task.id, sessionId: session.id });
        await this.tasks.save(task);
      },
    );
    return this.finished(started, {
      repo,
      worktree,
      session,
      flowStep: null,
    });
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
    { repoId, written, neverMade }: WorktreeRetryRead,
  ): Promise<WorktreeRetryPlan> {
    const task = await this.tasks.getById(taskId);
    if (task === null || task.isArchived()) {
      throw new ArgumentInvalidException("no live task has this id");
    }
    const conversationLevel = await this.flows.conversationLevelOf(taskId);
    if (neverMade && conversationLevel === null) {
      throw new ArgumentInvalidException("no worktree of this task failed");
    }
    if (conversationLevel === "personal") {
      const folder = this.flows.personalFolder();
      return {
        kind: "checkout",
        input: {
          taskId,
          repoId: null,
          folder,
          branch: null,
        },
      };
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
    if (neverMade) {
      const branch = await this.repos.currentBranch(repo);
      return {
        kind: "checkout",
        input: {
          taskId,
          repoId: repo.id,
          folder: repo.root,
          branch,
        },
      };
    }
    const prompt = await this.sessions.firstPromptOf(taskId);
    const launchNote =
      written === null
        ? await this.flows.launchNoteOf(taskId, {
            title: task.title,
            start: await this.repos.startNameOf({
              root: repo.root,
              ref: repo.startRef,
            }),
          })
        : written.launchNote;
    const startRef =
      written === null
        ? repo.startRef
        : await this.repos.startRefOf(repo, { startRef: null, taskId });
    return {
      kind: "worktree",
      input: {
        taskId,
        repoId: repo.id,
        repoRoot: repo.root,
        repoName: repo.name,
        title: task.title,
        prompt: prompt ?? task.title,
        launchNote,
        startRef,
        refresh: async () => {
          await this.repos.freshStart(repo, startRef);
        },
        brought: await this.flows.broughtOf(taskId),
        beforeUse: (folder) => this.flows.toolsCompared({ taskId, folder }),
      },
    };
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
      repo === null ? null : this.repos.remoteOf(repo),
    ]);
    if ((await this.tasks.getById(id)) !== null) {
      throw new ArgumentInvalidException("a task already has this id");
    }
    this.organisations.created(id, ownership);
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
      repoName: repo?.name ?? PERSONAL_PLACE,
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
    return { task, attached };
  }

  private async finished(
    { task, attached }: StartedTask,
    { repo, worktree, session, flowStep }: TaskFinish,
  ): Promise<CreateTaskResponseDto> {
    if (repo !== null) {
      this.repos.fetchBase(repo);
    }
    const kept =
      worktree.branch === null
        ? task
        : await this.keptOnBranch(task, worktree.branch);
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
    branch: string,
  ): Promise<TaskAggregate> {
    try {
      return (await this.list.keepBranch(task.id, branch)) ?? task;
    } catch (error) {
      this.logger.error("the branch of a new task could not be kept", {
        err: error,
      });
      return task;
    }
  }
}
