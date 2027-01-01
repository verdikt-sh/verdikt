import { Injectable } from "@nestjs/common";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  TaskService,
  type TaskSummary,
} from "@repo/core/modules/task/task.service";

export interface ArchivedTaskFacts {
  taskId: string;
  title: string;
  orgId: string;
  archivedAt: Date;
  isPersonal: boolean;
}

function factsOf(
  { taskId, title, orgId, archivedAt }: TaskSummary,
  isShared: boolean,
): ArchivedTaskFacts | null {
  return archivedAt === null
    ? null
    : { taskId, title, orgId, archivedAt, isPersonal: !isShared };
}

@Injectable()
export class ArchivedTasksService {
  public constructor(
    private readonly tasks: TaskService,
    private readonly server: ServerService,
  ) {}

  public async all(): Promise<ReadonlyMap<string, ArchivedTaskFacts>> {
    const [summaries, connections, conversations] = await Promise.all([
      this.tasks.summaries(),
      this.server.connections(),
      this.tasks.conversationOwners(),
    ]);
    const attached = new Set(connections.map(({ orgId }) => orgId));
    const apart = new Set(conversations.map(({ taskId }) => taskId));
    return new Map(
      summaries.flatMap((summary) => {
        const { orgId, taskId } = summary;
        const facts = factsOf(
          summary,
          attached.has(orgId) && !apart.has(taskId),
        );
        return facts === null ? [] : [[taskId, facts] as const];
      }),
    );
  }

  public async of(taskId: string): Promise<ArchivedTaskFacts | null> {
    const [summary, shared] = await Promise.all([
      this.tasks.summaryOf(taskId),
      this.tasks.sharedOwnerOf(taskId),
    ]);
    if (summary === null) {
      return null;
    }
    const isAttached =
      shared !== null && (await this.server.membership(shared.orgId)) !== null;
    return factsOf(summary, isAttached);
  }
}
