import type { FlowService } from "@repo/core/modules/flow/flow.service";
import type { PreferenceService } from "@repo/core/modules/preference/preference.service";
import type { ServerService } from "@repo/core/modules/server/server.service";
import type { SessionService } from "@repo/core/modules/session/session.service";
import type { TaskService } from "@repo/core/modules/task/task.service";
import type { CommandSpaces } from "@repo/host/command/space-boundary";

export interface HostCommandSpacesInput {
  readonly tasks: Pick<TaskService, "factsOf" | "spaceOf">;
  readonly preferences: Pick<PreferenceService, "attachedOrganisations">;
  readonly server: Pick<ServerService, "shownOrganisation">;
  readonly sessions: Pick<SessionService, "callersOf">;
  readonly flows: Pick<FlowService, "tasksOfRuns">;
}

export class HostCommandSpaces implements CommandSpaces {
  public constructor(private readonly input: HostCommandSpacesInput) {}

  public shown(): Promise<string | null> {
    return this.input.server.shownOrganisation();
  }

  public async spacesOfOrgs(
    orgIds: readonly string[],
  ): Promise<ReadonlyMap<string, string | null>> {
    const attached = await this.input.preferences.attachedOrganisations();
    return new Map(
      orgIds.map((orgId) => [orgId, this.input.tasks.spaceOf(orgId, attached)]),
    );
  }

  public async spacesOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string | null>> {
    const { tasks, preferences } = this.input;
    const [facts, attached] = await Promise.all([
      tasks.factsOf(taskIds),
      preferences.attachedOrganisations(),
    ]);
    return new Map(
      [...facts].map(([taskId, { orgId }]) => [
        taskId,
        tasks.spaceOf(orgId, attached),
      ]),
    );
  }

  public async tasksOfSessions(
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const callers = await this.input.sessions.callersOf(sessionIds);
    return new Map(
      [...callers].map(([sessionId, { taskId }]) => [sessionId, taskId]),
    );
  }

  public tasksOfRuns(
    runIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    return this.input.flows.tasksOfRuns(runIds);
  }
}
