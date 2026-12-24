import { stripVTControlCharacters } from "node:util";

import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface SessionScreenProps {
  taskId: string;
  screen: string;
}

export interface KeepSessionScreenInput extends SessionScreenProps {
  sessionId: string;
  at: Date;
}

export class SessionScreenAggregate extends Entity<SessionScreenProps> {
  public static keep(input: KeepSessionScreenInput): SessionScreenAggregate {
    return new SessionScreenAggregate({
      id: input.sessionId,
      props: { taskId: input.taskId, screen: input.screen },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get sessionId(): string {
    return this.id;
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get screen(): string {
    return this.props.screen;
  }

  public isBlank(): boolean {
    return stripVTControlCharacters(this.screen).trim() === "";
  }
}
