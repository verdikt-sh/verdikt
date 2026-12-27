import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";

@Injectable()
export class FlowStepTurnOffService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly turns: FlowTaskTurnService,
    private readonly clock: ClockService,
  ) {}

  public async interrupts(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<boolean> {
    return (
      (runsInSession(run.path().snapshotStep(seq)) ||
        (await this.playsVariant(run, seq))) &&
      !(await this.turns.isOn(run.taskId)) &&
      run.interruptAt(seq, this.clock.now())
    );
  }

  public async cuts(run: FlowRunAggregate, seq: number): Promise<boolean> {
    const kind = run.path().snapshotStep(seq)?.kind;
    return kind === "script" || kind === "tool"
      ? run.interruptAt(seq, this.clock.now())
      : this.interrupts(run, seq);
  }

  public async playsVariant(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<boolean> {
    if (run.isVariantAt(seq)) {
      return true;
    }
    const parent = run.parent();
    const above =
      parent === null ? null : await this.runs.getById(parent.runId);
    return (
      parent !== null &&
      above !== null &&
      (await this.playsVariant(above, parent.seq))
    );
  }
}
