import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface NewFlowProps {
  name: string;
  path: string;
  request: string | null;
  taskId: string | null;
  sessionId: string | null;
}

export interface NewFlowInput extends NewFlowProps {
  flowId: string;
  at: Date;
}

export class NewFlowAggregate extends Entity<NewFlowProps> {
  public static of({ flowId, at, ...props }: NewFlowInput): NewFlowAggregate {
    return new NewFlowAggregate({
      id: flowId,
      props,
      createdAt: at,
      updatedAt: at,
    });
  }

  public get flowId(): string {
    return this.id;
  }

  public get name(): string {
    return this.props.name;
  }

  public get path(): string {
    return this.props.path;
  }

  public get request(): string | null {
    return this.props.request;
  }

  public get taskId(): string | null {
    return this.props.taskId;
  }

  public get sessionId(): string | null {
    return this.props.sessionId;
  }
}
