import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  FlowEventType,
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface StepStartPayload {
  stepId: string;
  round: number;
  sessionId: string | null;
}

export interface StatusPayload {
  status: RunStatus;
}

export interface StepStartContent {
  type: "step-start";
  payload: StepStartPayload;
}

export interface StatusContent {
  type: "step-result" | "finish";
  payload: StatusPayload;
}

export type FlowEventContent = StepStartContent | StatusContent;

export type FlowEventPayload = FlowEventContent["payload"];

export interface FlowEventKey {
  type: FlowEventType;
  seq: number;
}

export interface FlowEventProps {
  id: string;
  seq: number | null;
  content: FlowEventContent;
  at: Date;
}

export class FlowEventVO extends ValueObject<FlowEventProps> {
  public get id(): string {
    return this.props.id;
  }

  public get seq(): number | null {
    return this.props.seq;
  }

  public get content(): FlowEventContent {
    return this.props.content;
  }

  public get at(): Date {
    return this.props.at;
  }

  public isOf({ type, seq }: FlowEventKey): boolean {
    return this.props.content.type === type && this.props.seq === seq;
  }

  protected validate(): void {
    return undefined;
  }
}
