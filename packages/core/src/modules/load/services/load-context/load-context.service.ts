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
    const on = live.filter((task) => task.state === "on");
    const onIds = on.map(({ taskId }) => taskId);
    const [places, ports, lanes, sessions] = await Promise.all([
      this.worktrees.placesOf(onIds),
      this.ports.findEach(onIds),
      this.lanesOf(onIds),
      this.sessions.forTasks(live.map((task) => task.taskId)),
    ]);
    this.context = {
      tasks: on.flatMap(({ taskId, branch }) => {
        const place = places.get(taskId) ?? null;
        const repoId = place?.repoId ?? null;
        return place === null || repoId === null
          ? []
          : [
              {
                taskId,
                repoId,
                worktreePath: place.path,
                branch,
                ports: ports.get(taskId) ?? null,
              },
            ];
      }),
      lanes,
      sessionTask: new Map(
        [...sessions].flatMap(([taskId, views]) =>
          views.map((view): [string, string] => [view.id, taskId]),
        ),
      ),
      appRootPid: this.system.parentPid(),
    };
    return this.context;
  }

  private async lanesOf(taskIds: readonly string[]): Promise<LoadLane[]> {
    const lanes = await this.worktrees.lanesOfTasks(taskIds);
    const ports = await this.ports.findEachLane(
      lanes.map(({ laneId }) => laneId),
    );
    return lanes.map(({ taskId, laneId, path }) => ({
      taskId,
      worktreePath: path,
      ports: ports.get(laneId) ?? null,
    }));
  }
}
