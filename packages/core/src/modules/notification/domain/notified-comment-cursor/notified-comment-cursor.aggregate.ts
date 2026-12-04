import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface NotifiedCommentCursorProps {
  seq: number;
}

export interface StartNotifiedCommentCursorInput {
  orgId: string;
  seq: number;
  at: Date;
}

export class NotifiedCommentCursorAggregate extends Entity<NotifiedCommentCursorProps> {
  public static start(
    input: StartNotifiedCommentCursorInput,
  ): NotifiedCommentCursorAggregate {
    return new NotifiedCommentCursorAggregate({
      id: input.orgId,
      props: { seq: input.seq },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get orgId(): string {
    return this.id;
  }

  public get seq(): number {
    return this.props.seq;
  }

  public isPast(seq: number): boolean {
    return seq > this.props.seq;
  }

  public advance(seq: number, at: Date): void {
    if (seq <= this.props.seq) {
      return;
    }
    this.props.seq = seq;
    this.touch(at);
  }
}
