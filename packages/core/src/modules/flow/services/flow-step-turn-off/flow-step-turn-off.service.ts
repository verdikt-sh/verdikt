import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { FlowRunInterruptionService } from "@repo/core/modules/flow/services/flow-run-interruption/flow-run-interruption.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import { SessionService } from "@repo/core/modules/session/session.service";

@Injectable()
export class FlowStepTurnOffService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly turns: FlowTaskTurnService,
    private readonly clock: ClockService,
    private readonly notice: FlowRunNoticeService,
    private readonly interruptions: FlowRunInterruptionService,
    private readonly sessions: SessionService,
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

  public async keepsCut(run: FlowRunAggregate): Promise<void> {
    await this.runs.save(run);
    this.notice.runChanged(run);
    await this.told(run);
  }

  public async told(run: FlowRunAggregate): Promise<void> {
    if (
      this.sessions.isQuitting() ||
      (await this.turns.isOn(run.taskId)) ||
      (await this.turns.isAway(run.taskId))
    ) {
      return;
    }
    this.interruptions.interrupted(run, "turned-off");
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
