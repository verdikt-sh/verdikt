import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";

export type FlowConversationPurpose = "new" | "change";

export interface FlowConversationProps {
  sessionId: string;
  flowId: string;
  flowName: string;
  level: NewFlowLevel;
  path: string;
  request: string;
  purpose: FlowConversationPurpose;
  before: string | null;
  writtenAt: Date | null;
}

export interface FlowConversationInput extends FlowConversationProps {
  taskId: string;
  at: Date;
}

export class FlowConversationAggregate extends Entity<FlowConversationProps> {
  public static of({
    taskId,
    at,
    ...props
  }: FlowConversationInput): FlowConversationAggregate {
    return new FlowConversationAggregate({
      id: taskId,
      props,
      createdAt: at,
      updatedAt: at,
    });
  }

  public get taskId(): string {
    return this.id;
  }

  public get sessionId(): string {
    return this.props.sessionId;
  }

  public get flowId(): string {
    return this.props.flowId;
  }

  public get flowName(): string {
    return this.props.flowName;
  }

  public get level(): NewFlowLevel {
    return this.props.level;
  }

  public get path(): string {
    return this.props.path;
  }

  public get request(): string {
    return this.props.request;
  }

  public get purpose(): FlowConversationPurpose {
    return this.props.purpose;
  }

  public get before(): string | null {
    return this.props.before;
  }

  public get writtenAt(): Date | null {
    return this.props.writtenAt;
  }

  public fileSeen(at: Date): boolean {
    if (this.props.writtenAt !== null) {
      return false;
    }
    this.props.writtenAt = at;
    return true;
  }

  public wrote(flowId: string): boolean {
    return this.props.purpose === "new" && this.props.flowId === flowId;
  }

  public textBefore(): string | null {
    return this.props.purpose === "new" ? "" : this.props.before;
  }
}
