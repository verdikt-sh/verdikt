import { Injectable } from "@nestjs/common";
import { PortService } from "@repo/core/modules/port/port.service";
import { scriptRunIdOf } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptLaunchNotPassedException } from "@repo/core/modules/script/domain/script-run/script-run.exceptions";
import { WorktreeEnvironmentDomainService } from "@repo/core/modules/script/domain/services/worktree-environment/worktree-environment.domain-service";
import { LanePlaceService } from "@repo/core/modules/script/services/lane-place/lane-place.service";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { TaskOffException } from "@repo/core/modules/task/domain/task/task.exceptions";
import { TaskService } from "@repo/core/modules/task/task.service";

export interface ShellPlace {
  cwd: string;
  env: Record<string, string>;
}

export interface ShellPlaceInput {
  taskId: string;
  laneId: string | null;
}

@Injectable()
export class ShellPlaceService {
  public constructor(
    private readonly views: ScriptViewService,
    private readonly watch: ScriptWatchService,
    private readonly tasks: TaskService,
    private readonly ports: PortService,
    private readonly lanes: LanePlaceService,
    private readonly environments: WorktreeEnvironmentDomainService,
  ) {}

  public async placeOf({
    taskId,
    laneId,
  }: ShellPlaceInput): Promise<ShellPlace> {
    const place = await this.views.placeOf(taskId);
    if ((await this.tasks.stateOf(taskId)) === "off") {
      throw new TaskOffException("the task is off", { metadata: { taskId } });
    }
    const key = scriptRunIdOf(taskId, "launch");
    const launch =
      this.watch.status(key) === null ? await this.views.knownRunOf(key) : null;
    if (launch?.status !== "passed" && launch?.status !== "absent") {
      throw new ScriptLaunchNotPassedException(
        "launch has not passed in the worktree of this task",
        { metadata: { taskId } },
      );
    }
    if (laneId === null) {
      const range = await this.ports.claim(taskId);
      return { cwd: place.path, env: this.environments.environmentOf(range) };
    }
    const lane = await this.lanes.shellOf({ taskId, laneId }, place);
    return { cwd: lane.path, env: this.environments.environmentOf(lane.range) };
  }
}
