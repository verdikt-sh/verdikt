import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import {
  FlowEventVO,
  type StatusContent,
  type StepStartPayload,
} from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import type {
  RecordInput,
  TakenBackStep,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface PendingEventsProps {
  events: readonly FlowEventVO[];
  takenBack: readonly TakenBackStep[];
}

export interface EndedInput {
  seq: number;
  status: RunStatus;
  at: Date;
}

interface StatusInput {
  type: StatusContent["type"];
  status: RunStatus;
  seq: number | null;
  at: Date;
}

export interface StartedStep extends StepStartPayload {
  seq: number;
}

export interface PendingEnds {
  failed: number | null;
  finished: { status: RunStatus; at: Date } | null;
}

export class PendingEventsVO extends ValueObject<PendingEventsProps> {
  public static none(): PendingEventsVO {
    return new PendingEventsVO({ events: [], takenBack: [] });
  }

  public get events(): readonly FlowEventVO[] {
    return this.props.events;
  }

  public get takenBack(): readonly TakenBackStep[] {
    return this.props.takenBack;
  }

  public ends(): PendingEnds {
    const failed = this.props.events.find(
      ({ content }) =>
        content.type === "step-result" && content.payload.status === "failed",
    );
    const finish = this.props.events.findLast(
      ({ content }) => content.type === "finish",
    );
    return {
      failed: failed?.seq ?? null,
      finished:
        finish?.content.type === "finish"
          ? { status: finish.content.payload.status, at: finish.at }
          : null,
    };
  }

  public with(input: RecordInput): PendingEventsVO {
    const last = this.props.events.at(-1) ?? null;
    return new PendingEventsVO({
      ...this.props,
      events: [...this.props.events, FlowEventVO.after(last, input)],
    });
  }

  public started(step: StartedStep, at: Date): PendingEventsVO {
    const { stepId, round, sessionId, seq } = step;
    const payload = { stepId, round, sessionId };
    return this.with({ content: { type: "step-start", payload }, seq, at });
  }

  public suspended(seq: number, at: Date): PendingEventsVO {
    return this.withStatus({ type: "suspended", status: "suspended", seq, at });
  }

  public resumed(seq: number, at: Date): PendingEventsVO {
    return this.withStatus({ type: "resumed", status: "running", seq, at });
  }

  public budgetReached(seq: number, at: Date): PendingEventsVO {
    return this.withStatus({
      type: "budget-reached",
      status: "success",
      seq,
      at,
    });
  }

  public ended(input: EndedInput): PendingEventsVO {
    return this.withStatus({ type: "step-result", ...input });
  }

  public finished(status: RunStatus, at: Date): PendingEventsVO {
    return this.withStatus({ type: "finish", status, seq: null, at });
  }

  public without(removed: TakenBackStep): PendingEventsVO {
    return new PendingEventsVO({
      events: this.props.events.filter(
        (event) => !removed.events.some((key) => event.isOf(key)),
      ),
      takenBack: [...this.props.takenBack, removed],
    });
  }

  private withStatus({ type, status, seq, at }: StatusInput): PendingEventsVO {
    return this.with({ content: { type, payload: { status } }, seq, at });
  }

  protected validate(): void {
    return undefined;
  }
}
