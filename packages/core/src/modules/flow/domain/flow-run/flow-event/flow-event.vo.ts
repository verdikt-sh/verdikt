import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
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
  type: "step-result" | "suspended" | "resumed" | "finish" | "budget-reached";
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

const MILLISECOND_PREFIX = 13;
const UUID_GROUPS = [8, 4, 4, 4, 12] as const;

export class FlowEventVO extends ValueObject<FlowEventProps> {
  public static after(
    last: FlowEventVO | null,
    props: Omit<FlowEventProps, "id">,
  ): FlowEventVO {
    return new FlowEventVO({
      ...props,
      id: FlowEventVO.idAfter(last?.id ?? null, props.at),
    });
  }

  private static idAfter(last: string | null, at: Date): string {
    const id = uuidV7(at);
    if (
      last === null ||
      id > last ||
      id.slice(0, MILLISECOND_PREFIX) !== last.slice(0, MILLISECOND_PREFIX)
    ) {
      return id;
    }
    return FlowEventVO.successor(last);
  }

  private static successor(last: string): string {
    const hex = last.replaceAll("-", "");
    const next = (BigInt(`0x${hex}`) + 1n)
      .toString(16)
      .padStart(hex.length, "0");
    let start = 0;
    return UUID_GROUPS.map((length) => {
      const group = next.slice(start, start + length);
      start += length;
      return group;
    }).join("-");
  }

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
