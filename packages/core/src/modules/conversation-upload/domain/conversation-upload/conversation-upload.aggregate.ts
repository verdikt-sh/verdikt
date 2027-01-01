import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  ConversationTail,
  ConversationUploadOwner,
  ConversationUploadRefusal,
  ConversationUploadState,
  KeptConversation,
} from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";

export interface ConversationUploadProps
  extends ConversationUploadOwner, KeptConversation {
  copyId: string;
  offset: number;
  nextSeq: number;
  pendingEnd: number | null;
  tail: ConversationTail | null;
  state: ConversationUploadState;
  refusal: ConversationUploadRefusal | null;
}

export interface FollowedConversation {
  id: string;
  owner: ConversationUploadOwner;
  kept: KeptConversation;
  copyId: string;
  at: Date;
}

export class ConversationUploadAggregate extends Entity<ConversationUploadProps> {
  public static follow({
    id,
    owner,
    kept,
    copyId,
    at,
  }: FollowedConversation): ConversationUploadAggregate {
    return new ConversationUploadAggregate({
      id,
      props: {
        ...owner,
        ...kept,
        copyId,
        offset: 0,
        nextSeq: 0,
        pendingEnd: null,
        tail: null,
        state: "following",
        refusal: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get owner(): string {
    return this.props.owner;
  }

  public get conversationId(): string {
    return this.props.conversationId;
  }

  public get sessionId(): string {
    return this.props.sessionId;
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get file(): string {
    return this.props.file;
  }

  public get copyId(): string {
    return this.props.copyId;
  }

  public get offset(): number {
    return this.props.offset;
  }

  public get nextSeq(): number {
    return this.props.nextSeq;
  }

  public get pendingEnd(): number | null {
    return this.props.pendingEnd;
  }

  public get tail(): ConversationTail | null {
    return this.props.tail;
  }

  public get state(): ConversationUploadState {
    return this.props.state;
  }

  public get refusal(): ConversationUploadRefusal | null {
    return this.props.refusal;
  }

  public get isFollowing(): boolean {
    return this.props.state === "following";
  }

  public get takesSides(): boolean {
    return (
      this.props.nextSeq > 0 && ["following", "missing"].includes(this.state)
    );
  }

  public belongsTo({ orgId, owner }: ConversationUploadOwner): boolean {
    return this.props.orgId === orgId && this.props.owner === owner;
  }

  public keptAgain(
    { sessionId, taskId, file }: Omit<KeptConversation, "conversationId">,
    at: Date,
  ): void {
    this.props.sessionId = sessionId;
    this.props.taskId = taskId;
    this.props.file = file;
    if (this.props.state === "missing") {
      this.props.state = "following";
    }
    this.touch(at);
  }

  public restart(copyId: string, at: Date): void {
    this.props.copyId = copyId;
    this.props.offset = 0;
    this.props.nextSeq = 0;
    this.props.pendingEnd = null;
    this.props.tail = null;
    this.touch(at);
  }

  public pending(end: number, at: Date): void {
    this.props.pendingEnd = end;
    this.touch(at);
  }

  public stored(
    { end, tail }: { end: number; tail: ConversationTail },
    at: Date,
  ): void {
    this.props.offset = end;
    this.props.nextSeq += 1;
    this.props.pendingEnd = null;
    this.props.tail = tail;
    this.touch(at);
  }

  public refuse(refusal: ConversationUploadRefusal, at: Date): void {
    this.props.state = "refused";
    this.props.refusal = refusal;
    this.props.pendingEnd = null;
    this.touch(at);
  }

  public missing(at: Date): void {
    this.props.state = "missing";
    this.touch(at);
  }

  public tooLarge(at: Date): void {
    this.props.state = "too-large";
    this.props.pendingEnd = null;
    this.touch(at);
  }
}
