import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  AgentAccountService,
  type TaskSpaces,
} from "@repo/core/modules/agent-account/agent-account.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  PICKED_UP_TASK_REPOSITORY,
  type PickedUpTaskRepositoryPort,
} from "@repo/core/modules/task/database/picked-up-task/picked-up-task.repository.port";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
  type TaskReturn,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { TaskReturnedToPersonalEvent } from "@repo/core/modules/task/domain/task/task-returned-to-personal.event";
import {
  TaskAggregate,
  type TaskOwnership,
} from "@repo/core/modules/task/domain/task/task.aggregate";
import { OrganisationNotConnectedException } from "@repo/core/modules/task/domain/task/task.exceptions";

const OWNERS = "owners";

export interface TaskOrganisationMoveInput {
  taskId: string;
  orgId: string;
}

export interface OwnedTask extends TaskOwnership {
  taskId: string;
}

@Injectable()
export class TaskOrganisationService implements OnModuleInit, TaskSpaces {
  private readonly turns = new KeyedQueue();
  private readonly creating = new Map<string, string>();

  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    private readonly server: ServerService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly flows: FlowService,
    @Inject(PICKED_UP_TASK_REPOSITORY)
    private readonly pickedUp: PickedUpTaskRepositoryPort,
    private readonly accounts: AgentAccountService,
    private readonly secrets: FlowSecretService,
  ) {}

  public onModuleInit(): void {
    this.accounts.spacesWith(this);
    this.secrets.spacesWith({
      shown: () => this.server.shownOrganisation(),
      spacesOf: (taskIds) => this.spacesOf(taskIds),
    });
  }

  public created(taskId: string, { orgId }: TaskOwnership): void {
    this.creating.set(taskId, orgId);
  }

  public async spacesOf(
    taskIds: readonly string[],
  ): Promise<Map<string, string>> {
    const orgs = new Map(
      taskIds.flatMap((taskId): [string, string][] => {
        const orgId = this.creating.get(taskId) ?? null;
        return orgId === null ? [] : [[taskId, orgId]];
      }),
    );
    const [tasks, pickedUp, attached] = await Promise.all([
      this.tasks.findByIds(taskIds),
      this.pickedUp.findAll(),
      this.preferences.attachedOrganisations(),
    ]);
    for (const { id, orgId } of [...pickedUp, ...tasks]) {
      orgs.set(id, orgId);
      this.creating.delete(id);
    }
    return new Map(
      [...orgs].flatMap(([taskId, orgId]): [string, string][] => {
        const space = TaskAggregate.spaceOf(orgId, attached);
        return space === null ? [] : [[taskId, space]];
      }),
    );
  }

  public saveNew(task: TaskAggregate, orgId: string | null): Promise<void> {
    return this.turns.run(OWNERS, async () => {
      task.follow(await this.preferences.writeIdentity(task.createdAt, orgId));
      await this.tasks.save(task);
    });
  }

  public moveToOrganisation(input: TaskOrganisationMoveInput): Promise<void> {
    return this.turns.run(OWNERS, () => this.move(input));
  }

  public returnToPersonal(input: TaskReturn): Promise<void> {
    return this.turns.run(OWNERS, () => this.giveBack(input));
  }

  public async organisationToLeave(
    taskId: string,
  ): Promise<TaskOwnership | null> {
    const at = this.clock.now();
    const [task, conversation, identities, personal] = await Promise.all([
      this.tasks.getById(taskId),
      this.flows.conversationLevelOf(taskId),
      this.preferences.get("organisationIdentities"),
      this.preferences.localIdentity(at),
    ]);
    if (task === null || conversation !== null || task.isArchived()) {
      throw new ArgumentInvalidException(
        "only a live task of mine that is not a conversation on a flow or a tool goes back to Personal",
      );
    }
    if (task.orgId === personal.orgId) {
      return null;
    }
    if (task.isPersonal(new Set(Object.keys(identities)))) {
      throw new OrganisationNotConnectedException(
        `organisation ${task.orgId} is not connected`,
      );
    }
    return { orgId: task.orgId, owner: task.owner };
  }

  private async giveBack(input: TaskReturn): Promise<void> {
    await this.tasks.returnToPersonal(input);
    this.events.publishAll(
      (input.taskIds ?? []).map(
        (taskId) => new TaskReturnedToPersonalEvent(taskId, input.orgId),
      ),
    );
    this.accounts.moved();
  }

  private async move({
    taskId,
    orgId,
  }: TaskOrganisationMoveInput): Promise<void> {
    if ((await this.flows.conversationLevelOf(taskId)) !== null) {
      throw new ArgumentInvalidException(
        "a conversation on a flow or a tool stays in Personal",
      );
    }
    const [connection, identities] = await Promise.all([
      this.server.connection(orgId),
      this.preferences.get("organisationIdentities"),
    ]);
    const to = identities[orgId];
    if (connection === null || to === undefined) {
      throw new OrganisationNotConnectedException(
        `organisation ${orgId} is not connected`,
      );
    }
    const task = await this.tasks.getById(taskId);
    if (task === null) {
      throw new ArgumentInvalidException("no task has this id");
    }
    const from = { orgId: task.orgId, owner: task.owner };
    task.moveToOrganisation({
      to,
      attached: new Set(Object.keys(identities)),
      at: this.clock.now(),
    });
    await this.tasks.moveToOrganisation(task);
    this.events.publish(new TaskMovedToOrganisationEvent(task.id, from, to));
    this.accounts.moved();
  }

  public async sharedOwnerOf(taskId: string): Promise<TaskOwnership | null> {
    const [task, conversation] = await Promise.all([
      this.tasks.getById(taskId),
      this.flows.conversationLevelOf(taskId),
    ]);
    return task === null || conversation !== null
      ? null
      : { orgId: task.orgId, owner: task.owner };
  }

  public async conversationOwners(): Promise<OwnedTask[]> {
    const [live, archived, conversations] = await Promise.all([
      this.tasks.findAll(),
      this.tasks.findArchived(),
      this.flows.conversations(),
    ]);
    return [...live, ...archived]
      .filter(({ id }) => conversations.taskIds.has(id))
      .map(({ id, orgId, owner }) => ({ taskId: id, orgId, owner }));
  }
}
