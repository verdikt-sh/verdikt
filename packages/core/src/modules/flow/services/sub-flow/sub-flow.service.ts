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
import { ChildStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/child-step-failed.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import type { StepOutputs } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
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
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { FlowStepTurnOffService } from "@repo/core/modules/flow/services/flow-step-turn-off/flow-step-turn-off.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

type SubFlowEvent =
  | ChildRunDueEvent
  | ChildRunEndedEvent
  | ChildStepFailedEvent
  | FlowRunStoppedEvent
  | FlowStepFailedEvent;

interface EndedChild {
  seq: number;
  status: "success" | "failed";
  failure: string | null;
  outputs: StepOutputs;
}

type ChildSnapshot =
  | { kind: "ready"; snapshot: FlowSnapshot }
  | { kind: "refused"; reason: string };

interface DueChild {
  seq: number;
  item: ItemValue | null;
}

@EventsHandler(
  ChildRunDueEvent,
  ChildRunEndedEvent,
  ChildStepFailedEvent,
  FlowRunStoppedEvent,
  FlowStepFailedEvent,
)
@Injectable()
export class SubFlowService implements IEventHandler<SubFlowEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly control: FlowRunControlService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly failures: FlowStepFailureService,
    private readonly inputs: FlowInputDomainService,
    private readonly subFlows: SubFlowDomainService,
    private readonly clock: ClockService,
    private readonly turnOffs: FlowStepTurnOffService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async handle(event: SubFlowEvent): Promise<void> {
    if (event instanceof FlowRunStoppedEvent) {
      await this.stopped(event.props.runId);
      return;
    }
    if (event instanceof FlowStepFailedEvent) {
      await this.leftByFailure(event.props);
      return;
    }
    const at =
      event instanceof ChildRunDueEvent
        ? { runId: event.props.runId, seq: event.props.seq }
        : event.props.parent;
    try {
      await (event instanceof ChildRunDueEvent
        ? this.due(event.props)
        : this.childOver(event.props));
    } catch (error) {
      await this.failures.failed({
        ...at,
        reason:
          event instanceof ChildRunDueEvent
            ? "The sub-flow of this step could not start."
            : "The end of the sub-flow of this step could not be handled.",
        err: error,
      });
    }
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

  public async stoppedWithParent(run: FlowRunAggregate): Promise<boolean> {
    const parent = run.parent();
    if (
      parent === null ||
      (await this.runs.getById(parent.runId))?.status !== "canceled"
    ) {
      return false;
    }
    await this.control.stopInQueue(run);
    return true;
  }

  private due({ runId, seq, item }: ChildRunDueEvent["props"]): Promise<void> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run !== null) {
        await this.caughtUp(run, { seq, item });
      }
    });
  }

  private childOver({
    runId,
    parent,
  }: ChildRunEndedEvent["props"]): Promise<void> {
    return this.queue.queued(parent.runId, async () => {
      const [run, child] = await Promise.all([
        this.runs.getById(parent.runId),
        this.runs.getById(runId),
      ]);
      if (
        run !== null &&
        child !== null &&
        (await this.childOf(run, parent.seq))?.id === child.id
      ) {
        await this.caughtUp(run, { seq: parent.seq, item: null });
      }
    });
  }

  private leftByFailure({
    runId,
    seq,
  }: FlowStepFailedEvent["props"]): Promise<void> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run?.stepAt(seq)?.isIn("failed") === true) {
        await this.stopped(runId);
      }
    });
  }

  private async stopped(runId: string): Promise<void> {
    try {
      const children = await this.runs.childrenOf([runId]);
      for (const child of children.filter((one) => !one.isOver())) {
        await this.control.stop(child.id);
      }
    } catch (error) {
      this.logger.error("the sub-flow of a stopped run could not be stopped", {
        runId,
        err: error,
      });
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
      await this.wentOver(run, { seq: due.seq, child });
    } else if (await this.turnOffs.playsVariant(run, due.seq)) {
      await this.gaveUp(child.id);
    }
  }

  private gaveUp(runId: string): Promise<void> {
    return this.queue.queued(runId, async () => {
      const child = await this.runs.getById(runId);
      if (child?.givesUp(this.clock.now()) === true) {
        await this.runs.save(child);
        this.notice.runChanged(child);
      }
    });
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
    await this.stopped(run.id);
    const at = this.clock.now();
    const made = this.snapshotOf(run, { step, seq, item });
    if (made.kind === "refused") {
      await this.ended(run, {
        seq,
        status: "failed",
        failure: made.reason,
        outputs: {},
      });
      return;
    }
    const child = FlowRunAggregate.start({
      id: uuidV7(at),
      taskId: run.taskId,
      sessionId: randomUUID(),
      ref: step.flow.ref,
      source: step.flow.source,
      snapshot: made.snapshot,
      parent: { runId: run.id, seq },
      at,
    });
    await this.queue.queued(child.id, async () => {
      await this.runs.save(child);
      const head = child.currentStep();
      if (
        head !== null &&
        !child.isOver() &&
        child.variantRequest()?.kind !== "starting"
      ) {
        await this.scriptSteps.opened(child, { from: null, next: head, at });
      }
      this.notice.runChanged(child);
    });
  }

  private snapshotOf(
    run: FlowRunAggregate,
    { step, seq, item }: DueChild & { step: SnapshotFlowStep },
  ): ChildSnapshot {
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
      return { kind: "refused", reason: binding.reason };
    }
    const outside = this.inputs.outsideIn(step.flow.inputs, {
      argument: argument.given,
      filled: null,
      outside: this.subFlows.outsideArgument(step, run.snapshot),
    });
    return {
      kind: "ready",
      snapshot: {
        name: step.flow.ref.name,
        argument: argument.given,
        argumentSecret: binding.argumentSecret,
        inputs: binding.values,
        labels: [],
        steps: step.flow.steps,
        launch: run.snapshot.launch,
        skills: run.snapshot.skills,
        brought: [],
        skillVersions: step.flow.skillVersions,
        toolTrust: step.flow.toolTrust,
        outside,
      },
    };
  }

  private async wentOver(
    run: FlowRunAggregate,
    { seq, child }: { seq: number; child: FlowRunAggregate },
  ): Promise<void> {
    if (child.status === "canceled") {
      if (run.waitsOnChild(seq)) {
        await this.control.stopInQueue(run);
      }
      return;
    }
    const outputs = child.runs().lastOutputs();
    if (child.endedPaused()) {
      run.pause(this.clock.now());
    }
    await this.ended(
      run,
      child.status === "success"
        ? { seq, status: "success", failure: null, outputs }
        : {
            seq,
            status: "failed",
            failure: `The sub-flow "${child.snapshot.name}" failed.`,
            outputs,
          },
    );
  }

  private async ended(
    run: FlowRunAggregate,
    { seq, status, failure, outputs }: EndedChild,
  ): Promise<void> {
    const at = this.clock.now();
    const from = run.runs().sessionIds().at(-1) ?? null;
    const end = run.childEnded({
      seq,
      status,
      failure,
      outputs,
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
