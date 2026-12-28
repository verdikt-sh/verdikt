import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface NotifiedCommentCursorProps {
  seq: number;
  notified: ReadonlySet<string>;
}

export interface NumberedComment {
  commentId: string;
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
      props: { seq: input.seq, notified: new Set() },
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

  public get notified(): ReadonlySet<string> {
    return this.props.notified;
  }

  public isNews({ commentId, seq }: NumberedComment): boolean {
    return this.isPast(seq) && !this.props.notified.has(commentId);
  }

  public remember(commentIds: readonly string[]): void {
    this.props.notified = new Set([...this.props.notified, ...commentIds]);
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

  public startOver(at: Date): void {
    this.props.seq = 0;
    this.touch(at);
  }
}
