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

  public returnToPersonal(input: TaskReturn): Promise<void> {
    return this.tasks.returnToPersonal(input);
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
