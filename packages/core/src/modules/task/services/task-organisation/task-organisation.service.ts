import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
  type TaskReturn,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { TaskReturnedToPersonalEvent } from "@repo/core/modules/task/domain/task/task-returned-to-personal.event";
import type { TaskOwnership } from "@repo/core/modules/task/domain/task/task.aggregate";
import { OrganisationNotConnectedException } from "@repo/core/modules/task/domain/task/task.exceptions";

export interface TaskOrganisationMoveInput {
  taskId: string;
  orgId: string;
}

export interface OwnedTask extends TaskOwnership {
  taskId: string;
}

@Injectable()
export class TaskOrganisationService {
  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    private readonly server: ServerService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly flows: FlowService,
  ) {}

  public async moveToOrganisation({
    taskId,
    orgId,
  }: TaskOrganisationMoveInput): Promise<void> {
    if ((await this.flows.conversationOf(taskId)) !== null) {
      throw new ArgumentInvalidException(
        "a flow conversation stays in Personal",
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
  }

  public async returnToPersonal(input: TaskReturn): Promise<void> {
    await this.tasks.returnToPersonal(input);
    this.events.publishAll(
      (input.taskIds ?? []).map(
        (taskId) => new TaskReturnedToPersonalEvent(taskId, input.orgId),
      ),
    );
  }

  public async sharedOwnerOf(taskId: string): Promise<TaskOwnership | null> {
    const [task, conversation] = await Promise.all([
      this.tasks.getById(taskId),
      this.flows.conversationOf(taskId),
    ]);
    return task === null || conversation !== null
      ? null
      : { orgId: task.orgId, owner: task.owner };
  }

  public async flowConversationOwners(): Promise<OwnedTask[]> {
    const [live, archived, conversations] = await Promise.all([
      this.tasks.findAll(),
      this.tasks.findArchived(),
      this.flows.conversations(),
    ]);
    const ids = new Set(conversations.map(({ taskId }) => taskId));
    return [...live, ...archived]
      .filter(({ id }) => ids.has(id))
      .map(({ id, orgId, owner }) => ({ taskId: id, orgId, owner }));
  }
}
