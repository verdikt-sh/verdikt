import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { PortService } from "@repo/core/modules/port/port.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface RunLaneView {
  worktree: string | null;
  port: number | null;
}

const NO_WORKTREE: RunLaneView = { worktree: null, port: null };

export class RunLanes {
  private readonly byStep: Map<string, RunLaneView>;

  public constructor(
    lanes: readonly (RunLaneView & { runId: string; seq: number })[] = [],
  ) {
    this.byStep = new Map(
      lanes.map(({ runId, seq, worktree, port }) => [
        this.keyOf(runId, seq),
        { worktree, port },
      ]),
    );
  }

  public laneOf(
    run: FlowRunAggregate,
    step: StepRunEntity,
  ): RunLaneView | null {
    return step.parentSeq !== null && run.workspaceAt(step.parentSeq) === "own"
      ? (this.byStep.get(this.keyOf(run.id, step.seq)) ?? NO_WORKTREE)
      : null;
  }

  public worktreeOf(
    runId: string,
    played: { seq: number } | null,
  ): string | null {
    return played === null
      ? null
      : (this.byStep.get(this.keyOf(runId, played.seq))?.worktree ?? null);
  }

  private keyOf(runId: string, seq: number): string {
    return `${runId}/${String(seq)}`;
  }
}

@Injectable()
export class FlowRunLaneViewService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly ports: PortService,
  ) {}

  public async ofTasks(taskIds: readonly string[]): Promise<RunLanes> {
    const lanes = await Promise.all(
      [...new Set(taskIds)].map((taskId) => this.worktrees.lanesOfTask(taskId)),
    );
    return new RunLanes(
      await Promise.all(
        lanes.flat().map(async (lane) => ({
          runId: lane.runId,
          seq: lane.seq,
          worktree: lane.name,
          port: (await this.ports.findLane(lane.laneId))?.base ?? null,
        })),
      ),
    );
  }
}
