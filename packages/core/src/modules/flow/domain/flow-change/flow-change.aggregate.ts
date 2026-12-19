import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface FlowChangeProps {
  taskId: string;
  sessionId: string;
  before: string | null;
}

export interface FlowChangeInput extends FlowChangeProps {
  flowId: string;
  at: Date;
}

export class FlowChangeAggregate extends Entity<FlowChangeProps> {
  public static of({
    flowId,
    at,
    ...props
  }: FlowChangeInput): FlowChangeAggregate {
    return new FlowChangeAggregate({
      id: flowId,
      props,
      createdAt: at,
      updatedAt: at,
    });
  }

  public get flowId(): string {
    return this.id;
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get sessionId(): string {
    return this.props.sessionId;
  }

  public get before(): string | null {
    return this.props.before;
  }
}
