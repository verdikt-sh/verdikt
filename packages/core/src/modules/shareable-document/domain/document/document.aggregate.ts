import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface DocumentProps {
  orgId: string;
  owner: string;
  taskId: string;
  path: string;
  contentHash: string;
  size: number;
  deletedAt: Date | null;
}

export interface DocumentContent {
  contentHash: string;
  size: number;
}

export interface DocumentWriter {
  orgId: string;
  owner: string;
}

export interface DocumentWrite {
  identity: DocumentWriter;
  at: Date;
}

export interface NewDocumentInput extends DocumentWrite, DocumentContent {
  id: string;
  taskId: string;
  path: string;
}

export class DocumentAggregate extends Entity<DocumentProps> {
  public static create({
    id,
    taskId,
    path,
    contentHash,
    size,
    identity,
    at,
  }: NewDocumentInput): DocumentAggregate {
    return new DocumentAggregate({
      id,
      props: {
        orgId: identity.orgId,
        owner: identity.owner,
        taskId,
        path,
        contentHash,
        size,
        deletedAt: null,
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

  public get taskId(): string {
    return this.props.taskId;
  }

  public get path(): string {
    return this.props.path;
  }

  public get contentHash(): string {
    return this.props.contentHash;
  }

  public get size(): number {
    return this.props.size;
  }

  public get deletedAt(): Date | null {
    return this.props.deletedAt;
  }

  public get deleted(): boolean {
    return this.props.deletedAt !== null;
  }

  public holds(contentHash: string): boolean {
    return !this.deleted && this.props.contentHash === contentHash;
  }

  public write(
    { contentHash, size }: DocumentContent,
    { identity, at }: DocumentWrite,
  ): void {
    this.props.contentHash = contentHash;
    this.props.size = size;
    this.props.deletedAt = null;
    this.writtenBy({ identity, at });
  }

  public remove({ identity, at }: DocumentWrite): void {
    this.props.deletedAt = at;
    this.writtenBy({ identity, at });
  }

  public follow({ orgId, owner }: DocumentWriter): void {
    this.props.orgId = orgId;
    this.props.owner = owner;
  }

  private writtenBy({ identity, at }: DocumentWrite): void {
    this.follow(identity);
    this.touch(at);
  }
}
