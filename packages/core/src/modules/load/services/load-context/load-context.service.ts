import { Injectable } from "@nestjs/common";
import type {
  LoadContext,
  LoadLane,
} from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import { PortService } from "@repo/core/modules/port/port.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class LoadContextService {
  private context: LoadContext | null = null;

  public constructor(
    private readonly tasks: TaskService,
    private readonly worktrees: WorktreeService,
    private readonly sessions: SessionService,
    private readonly system: SystemService,
    private readonly ports: PortService,
  ) {}

  public async current(): Promise<LoadContext> {
    return this.context ?? (await this.refresh());
  }

  public async refresh(): Promise<LoadContext> {
    const live = (await this.tasks.summaries()).filter(
      (task) => !task.archived,
    );
    const [places, sessions] = await Promise.all([
      Promise.all(
        live
          .filter((task) => task.state === "on")
          .map(async ({ taskId, branch }) => {
            const [place, ports, lanes] = await Promise.all([
              this.worktrees.repoPlaceOf(taskId),
              this.ports.find(taskId),
              this.lanesOf(taskId),
            ]);
            return { taskId, branch, place, ports, lanes };
          }),
      ),
      this.sessions.forTasks(live.map((task) => task.taskId)),
    ]);
    this.context = {
      tasks: places.flatMap(({ taskId, branch, place, ports }) =>
        place === null
          ? []
          : [
              {
                taskId,
                repoId: place.repoId,
                worktreePath: place.path,
                branch,
                ports,
              },
            ],
      ),
      lanes: places.flatMap(({ lanes }) => lanes),
      sessionTask: new Map(
        [...sessions].flatMap(([taskId, views]) =>
          views.map((view): [string, string] => [view.id, taskId]),
        ),
      ),
      appRootPid: this.system.parentPid(),
    };
    return this.context;
  }

  private async lanesOf(taskId: string): Promise<LoadLane[]> {
    const lanes = await this.worktrees.lanesOfTask(taskId);
    return Promise.all(
      lanes.map(async ({ laneId, path }) => ({
        taskId,
        worktreePath: path,
        ports: await this.ports.findLane(laneId),
      })),
    );
  }
}
