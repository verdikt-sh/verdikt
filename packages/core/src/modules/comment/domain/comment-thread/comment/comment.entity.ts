import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  readVisibility,
  type Visibility,
} from "@repo/core/libs/visibility/visibility";

export interface CommentAuthorship {
  orgId: string;
  owner: string;
}

export interface CommentProps extends CommentAuthorship {
  visibility: string;
  body: string;
  editedAt: Date | null;
  deletedAt: Date | null;
}

export interface WriteCommentInput {
  id: string;
  body: string;
  author: CommentAuthorship;
  at: Date;
}

export class CommentEntity extends Entity<CommentProps> {
  public static write(input: WriteCommentInput): CommentEntity {
    return new CommentEntity({
      id: input.id,
      props: {
        orgId: input.author.orgId,
        owner: input.author.owner,
        visibility: "organization",
        body: input.body,
        editedAt: null,
        deletedAt: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get owner(): string {
    return this.props.owner;
  }

  public get visibility(): Visibility {
    return readVisibility(this.props.visibility);
  }

  public get storedVisibility(): string {
    return this.props.visibility;
  }

  public get body(): string {
    return this.props.body;
  }

  public get editedAt(): Date | null {
    return this.props.editedAt;
  }

  public get deletedAt(): Date | null {
    return this.props.deletedAt;
  }

  public get deleted(): boolean {
    return this.props.deletedAt !== null;
  }

  public edit(body: string, at: Date): void {
    this.props.body = body;
    this.props.editedAt = at;
    this.touch(at);
  }

  public delete(at: Date): void {
    this.props.body = "";
    this.props.deletedAt = at;
    this.touch(at);
  }
}
