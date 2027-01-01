import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface MemberDocumentCopyProps {
  orgId: string;
  taskId: string;
  path: string;
  contentHash: string;
  lastOpenedAt: Date;
  size: number | null;
}

export interface KeepMemberDocumentCopyInput extends Omit<
  MemberDocumentCopyProps,
  "lastOpenedAt" | "size"
> {
  lastOpenedAt?: Date;
  size?: number;
  at: Date;
}

export interface MemberDocumentCopyKey {
  taskId: string;
  path: string;
}

const KEY_SEPARATOR = ":";

export class MemberDocumentCopyAggregate extends Entity<MemberDocumentCopyProps> {
  public static keep({
    at,
    lastOpenedAt = at,
    size,
    ...props
  }: KeepMemberDocumentCopyInput): MemberDocumentCopyAggregate {
    return new MemberDocumentCopyAggregate({
      id: MemberDocumentCopyAggregate.idOf(props),
      props: { ...props, lastOpenedAt, size: size ?? null },
      createdAt: at,
      updatedAt: at,
    });
  }

  public static idOf({ taskId, path }: MemberDocumentCopyKey): string {
    return `${taskId}${KEY_SEPARATOR}${path}`;
  }

  public static keyOf(id: string): MemberDocumentCopyKey | null {
    const at = id.indexOf(KEY_SEPARATOR);
    return at <= 0
      ? null
      : { taskId: id.slice(0, at), path: id.slice(at + KEY_SEPARATOR.length) };
  }

  public get orgId(): string {
    return this.props.orgId;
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

  public get lastOpenedAt(): Date {
    return this.props.lastOpenedAt;
  }

  public get size(): number | null {
    return this.props.size;
  }

  public holds(contentHash: string): boolean {
    return this.props.contentHash === contentHash;
  }
}
