import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { ChildRunDueEvent } from "@repo/core/modules/flow/domain/flow-run/child-run-due.event";
import { ChildRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/child-run-ended.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  ItemValue,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { SnapshotFlowStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

type SubFlowEvent = ChildRunDueEvent | ChildRunEndedEvent | FlowRunStoppedEvent;

interface EndedChild {
  seq: number;
  child: FlowRunAggregate | null;
}

interface DueChild {
  seq: number;
  item: ItemValue | null;
}

@EventsHandler(ChildRunDueEvent, ChildRunEndedEvent, FlowRunStoppedEvent)
@Injectable()
export class SubFlowService implements IEventHandler<SubFlowEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly control: FlowRunControlService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly inputs: FlowInputDomainService,
    private readonly subFlows: SubFlowDomainService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public handle(event: SubFlowEvent): void {
    this.handled(event).catch((error: unknown) => {
      this.logger.error("a sub-flow did not move on", { err: error });
    });
  }

  public async resumedOnFlowStep(run: FlowRunAggregate): Promise<void> {
    const current = run.currentStep();
    if (current !== null) {
      await this.caughtUp(run, {
        seq: current.seq,
        item: current.item?.value ?? null,
      });
    }
  }

  private async handled(event: SubFlowEvent): Promise<void> {
    if (event instanceof ChildRunDueEvent) {
      const { runId, seq, item } = event.props;
      await this.queue.queued(runId, async () => {
        const run = await this.runs.getById(runId);
        if (run !== null) {
          await this.caughtUp(run, { seq, item });
        }
      });
      return;
    }
    if (event instanceof ChildRunEndedEvent) {
      const { runId, parent } = event.props;
      await this.queue.queued(parent.runId, async () => {
        const [run, child] = await Promise.all([
          this.runs.getById(parent.runId),
          this.runs.getById(runId),
        ]);
        if (
          run !== null &&
          child !== null &&
          (await this.childOf(run, parent.seq))?.id === child.id
        ) {
          await this.ended(run, { seq: parent.seq, child });
        }
      });
      return;
    }
    const children = await this.runs.childrenOf([event.props.runId]);
    for (const child of children.filter((one) => !one.isOver())) {
      await this.control.stop(child.id);
    }
  }

  private async caughtUp(run: FlowRunAggregate, due: DueChild): Promise<void> {
    if (!run.waitsOnChild(due.seq)) {
      return;
    }
    const child = await this.childOf(run, due.seq);
    if (child === null) {
      await this.started(run, due);
    } else if (child.isOver()) {
      await this.ended(run, { seq: due.seq, child });
    }
  }

  private async childOf(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<FlowRunAggregate | null> {
    return this.subFlows.childOf(
      { runId: run.id, step: run.stepAt(seq) },
      await this.runs.childrenOf([run.id]),
    );
  }

  private async started(
    run: FlowRunAggregate,
    { seq, item }: DueChild,
  ): Promise<void> {
    const step = run.path().snapshotStep(seq);
    if (step?.kind !== "flow") {
      return;
    }
    const at = this.clock.now();
    const snapshot = this.snapshotOf(run, { step, seq, item });
    if (snapshot === null) {
      await this.ended(run, { seq, child: null });
      return;
    }
    const child = FlowRunAggregate.start({
      id: uuidV7(at),
      taskId: run.taskId,
      sessionId: randomUUID(),
      ref: step.flow.ref,
      source: step.flow.source,
      snapshot,
      parent: { runId: run.id, seq },
      at,
    });
    await this.runs.save(child);
    const head = child.currentStep();
    if (head !== null) {
      await this.scriptSteps.opened(child, { from: null, next: head, at });
    }
    this.notice.runChanged(child);
  }

  private snapshotOf(
    run: FlowRunAggregate,
    { step, seq, item }: DueChild & { step: SnapshotFlowStep },
  ): FlowSnapshot | null {
    const argument = this.subFlows.argumentOf(step, {
      snapshot: run.snapshot,
      values: {
        outputs: run.runs().outputsBefore(seq),
        round: run.path().playAt(seq).round,
        item: item === null ? null : { step: step.id, value: item },
        variants: run.variantsBefore(seq),
      },
    });
    const binding = this.inputs.bound(step.flow.inputs, {
      flow: step.flow.ref.name,
      argument: argument.given,
      argumentSecret: argument.secret,
      filled: null,
    });
    if (binding.kind === "refused") {
      this.logger.warn("a sub-flow did not start", {
        runId: run.id,
        seq,
        reason: binding.reason,
      });
      return null;
    }
    return {
      name: step.flow.ref.name,
      argument: argument.given,
      argumentSecret: binding.argumentSecret,
      inputs: binding.values,
      steps: step.flow.steps,
      launch: run.snapshot.launch,
      skills: run.snapshot.skills,
    };
  }

  private async ended(
    run: FlowRunAggregate,
    { seq, child }: EndedChild,
  ): Promise<void> {
    const status = child?.status ?? "failed";
    const at = this.clock.now();
    const from = run.runs().sessionIds().at(-1) ?? null;
    const end = run.childEnded({
      seq,
      status: status === "success" || status === "canceled" ? status : "failed",
      outputs: child?.runs().lastOutputs() ?? {},
      nextSessionId: randomUUID(),
      at,
    });
    if (end.kind === "ignored") {
      return;
    }
    await this.runs.save(run);
    if (end.kind === "next") {
      await this.scriptSteps.opened(run, { from, next: end.step, at });
    }
    this.notice.runChanged(run);
  }
}
