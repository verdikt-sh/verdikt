import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  PortService,
  type PortRange,
} from "@repo/core/modules/port/port.service";
import { ScriptWorktreeNotReadyException } from "@repo/core/modules/script/domain/script-run/script-run.exceptions";
import { LaneScriptService } from "@repo/core/modules/script/services/lane-script/lane-script.service";
import { LaneWorktreeRemovedEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-removed.event";
import {
  type LaneStep,
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

interface ClosedLanes {
  taskId: string;
  runId: string;
  seqs: readonly number[];
}

export interface LaneShell {
  path: string;
  range: PortRange;
}

@EventsHandler(LaneWorktreeRemovedEvent)
@Injectable()
export class LanePlaceService implements IEventHandler<LaneWorktreeRemovedEvent> {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly ports: PortService,
    private readonly scripts: LaneScriptService,
  ) {}

  public async placeFor(
    step: LaneStep,
    place: WorktreePlace,
  ): Promise<WorktreePlace> {
    const lane = await this.worktrees.laneAt(step);
    if (lane === null) {
      return place;
    }
    await this.scripts.launched(lane, place.repoId);
    return { path: lane.path, repoId: place.repoId };
  }

  public async shellOf(
    { taskId, laneId }: { taskId: string; laneId: string },
    place: WorktreePlace,
  ): Promise<LaneShell> {
    const lanes = await this.worktrees.lanesOfTask(taskId);
    const lane = lanes.find((one) => one.laneId === laneId) ?? null;
    if (lane === null) {
      throw new ScriptWorktreeNotReadyException(
        "the worktree of this lane is gone",
        { metadata: { taskId, laneId } },
      );
    }
    await this.scripts.launched(lane, place.repoId);
    return { path: lane.path, range: await this.ports.claimLane(laneId) };
  }

  public async close({ taskId, runId, seqs }: ClosedLanes): Promise<boolean> {
    const lanes = await this.worktrees.lanesOfTask(taskId);
    return this.scripts.close(
      lanes
        .filter((lane) => lane.runId === runId && seqs.includes(lane.seq))
        .map(({ laneId }) => laneId),
    );
  }

  public async rangeFor(step: LaneStep): Promise<PortRange> {
    const lane = await this.worktrees.laneAt(step);
    return lane === null
      ? this.ports.claim(step.taskId)
      : this.ports.claimLane(lane.laneId);
  }

  public async handle(event: LaneWorktreeRemovedEvent): Promise<void> {
    this.scripts.forget(event.laneId);
    await this.ports.releaseLane(event.laneId);
  }
}
