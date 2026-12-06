import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  TASK_REPOSITORY,
  type TaskRepositoryPort,
} from "@repo/core/modules/task/database/task/task.repository.port";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { OrganisationNotConnectedException } from "@repo/core/modules/task/domain/task/task.exceptions";

export interface TaskOrganisationMoveInput {
  taskId: string;
  orgId: string;
}

@Injectable()
export class TaskOrganisationService {
  public constructor(
    @Inject(TASK_REPOSITORY) private readonly tasks: TaskRepositoryPort,
    private readonly server: ServerService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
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

  public returnToPersonal(orgId: string, to: WriteIdentity): Promise<void> {
    return this.tasks.returnToPersonal({ orgId, to });
  }
}
