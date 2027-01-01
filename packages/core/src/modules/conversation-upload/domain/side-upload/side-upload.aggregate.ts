import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  SideFileHeldBack,
  SideFileVersion,
  SideUploadState,
} from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.types";

export interface SideUploadProps extends SideFileVersion {
  nextSeq: number;
  sentHash: string | null;
  state: SideUploadState;
}

export interface BegunSideUpload extends SideFileVersion {
  id: string;
  at: Date;
}

const AFTERWARDS: Record<
  SideUploadState,
  "looked-at-again" | "over" | "waits"
> = {
  sending: "waits",
  sent: "over",
  refused: "over",
  "too-large": "over",
  "holds-secret": "looked-at-again",
  "secrets-lost": "looked-at-again",
  unreadable: "looked-at-again",
  unsure: "looked-at-again",
};

export class SideUploadAggregate extends Entity<SideUploadProps> {
  public static begin({
    id,
    at,
    ...version
  }: BegunSideUpload): SideUploadAggregate {
    return new SideUploadAggregate({
      id,
      props: { ...version, nextSeq: 0, sentHash: null, state: "sending" },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get uploadId(): string {
    return this.props.uploadId;
  }

  public get copyId(): string {
    return this.props.copyId;
  }

  public get path(): string {
    return this.props.path;
  }

  public get hash(): string {
    return this.props.hash;
  }

  public get bytes(): number {
    return this.props.bytes;
  }

  public get nextSeq(): number {
    return this.props.nextSeq;
  }

  public get sentHash(): string | null {
    return this.props.sentHash;
  }

  public get state(): SideUploadState {
    return this.props.state;
  }

  public isOf({ copyId, hash }: { copyId: string; hash: string }): boolean {
    return this.props.copyId === copyId && this.props.hash === hash;
  }

  public get isTriedAgain(): boolean {
    return AFTERWARDS[this.props.state] !== "over";
  }

  public get isWaiting(): boolean {
    return AFTERWARDS[this.props.state] === "waits";
  }

  public get heldBack(): SideFileHeldBack | null {
    const { state } = this.props;
    return state === "sending" || state === "sent" ? null : state;
  }

  public stored(sentHash: string, at: Date): void {
    this.props.nextSeq += 1;
    this.props.sentHash = sentHash;
    this.touch(at);
  }

  public sent(at: Date): void {
    this.props.state = "sent";
    this.touch(at);
  }

  public holdBack(why: SideFileHeldBack, at: Date): void {
    this.props.state = why;
    this.touch(at);
  }
}
