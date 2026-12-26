import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { FlowService, LANE_GONE } from "@repo/core/modules/flow/flow.service";
import {
  PortService,
  type PortRange,
} from "@repo/core/modules/port/port.service";
import { ScriptWorktreeNotReadyException } from "@repo/core/modules/script/domain/script-run/script-run.exceptions";
import { LaneScriptService } from "@repo/core/modules/script/services/lane-script/lane-script.service";
import { LaneWorktreeRemovedEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-removed.event";
import {
  type LanePlace,
  type LaneStep,
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

interface ClosedLanes {
  taskId: string;
  runId: string;
  seqs: readonly number[];
}

interface PlayedStep extends LaneStep {
  lane: boolean;
}

const LANE_NOT_LAUNCHED =
  "The launch script could not run in the worktree of this lane.";

const SCRIPT_NOT_RUN = "The script of this step could not run.";
const FOLDER_GONE = "The folder this step runs in is gone.";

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
    private readonly flows: FlowService,
  ) {}

  public async placeFor(
    step: PlayedStep,
    place: WorktreePlace,
  ): Promise<WorktreePlace | null> {
    const lane = await this.worktrees.laneAt(step);
    if (lane === null || place.repoId === null) {
      return step.lane ? null : place;
    }
    await this.launched(lane, place);
    return { path: lane.path, repoId: place.repoId };
  }

  public failureOf(error: unknown, { lane }: PlayedStep): string {
    const folderGone =
      error instanceof ExceptionBase &&
      error.code === EXCEPTION_CODES.PROCESS_CWD_INVALID;
    if (!folderGone) {
      return SCRIPT_NOT_RUN;
    }
    return lane ? LANE_GONE : FOLDER_GONE;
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
    await this.launched(lane, place);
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

  public async rangeFor(step: PlayedStep): Promise<PortRange> {
    const lane = await this.worktrees.laneAt(step);
    if (lane === null && step.lane) {
      throw new ScriptWorktreeNotReadyException(
        "the worktree of this lane is gone",
        { metadata: { runId: step.runId, seq: step.seq } },
      );
    }
    return lane === null
      ? this.ports.claim(step.taskId)
      : this.ports.claimLane(lane.laneId);
  }

  public async handle(event: LaneWorktreeRemovedEvent): Promise<void> {
    this.scripts.forget(event.laneId);
    await this.ports.releaseLane(event.laneId);
  }

  private async launched(
    lane: LanePlace,
    { repoId }: WorktreePlace,
  ): Promise<void> {
    if (repoId === null) {
      return;
    }
    try {
      await this.scripts.launched(lane, repoId);
    } catch (error) {
      if (error instanceof ScriptWorktreeNotReadyException) {
        throw error;
      }
      const { runId, seq } = lane;
      await this.flows.stepFailed({
        runId,
        seq,
        reason: LANE_NOT_LAUNCHED,
        err: error,
      });
      throw error;
    }
  }
}
