import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  readVisibility,
  type Visibility,
} from "@repo/core/libs/visibility/visibility";
import {
  type CommentAnchorProps,
  CommentAnchorVO,
} from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";
import {
  CommentDocumentRefusedException,
  CommentNotFoundException,
  CommentNotTheAuthorException,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.exceptions";
import {
  type CommentAuthorship,
  CommentEntity,
} from "@repo/core/modules/comment/domain/comment-thread/comment/comment.entity";

const COMMENTED_DOCUMENT = /\.md$/iu;

export interface CommentThreadProps extends CommentAuthorship {
  visibility: string;
  taskId: string;
  path: string;
  anchor: CommentAnchorVO;
  resolvedAt: Date | null;
  resolvedBy: string | null;
  deletedAt: Date | null;
  comments: CommentEntity[];
}

export interface OpenCommentThreadInput {
  id: string;
  taskId: string;
  path: string;
  anchor: CommentAnchorProps;
  comment: { id: string; body: string };
  writtenWith: string | null;
  author: CommentAuthorship;
  at: Date;
}

export interface ReplyInput {
  id: string;
  body: string;
  writtenWith: string | null;
  author: CommentAuthorship;
  at: Date;
}

export interface EditCommentInput {
  commentId: string;
  body: string;
  writtenWith: string | null;
  by: string;
  at: Date;
}

export interface DeleteCommentInput {
  commentId: string;
  by: string;
  at: Date;
}

export class CommentThreadAggregate extends Entity<CommentThreadProps> {
  readonly #changed = new Set<string>();

  public static open(input: OpenCommentThreadInput): CommentThreadAggregate {
    if (!COMMENTED_DOCUMENT.test(input.path)) {
      throw new CommentDocumentRefusedException(
        "only a .md document takes comments",
      );
    }
    const first = CommentEntity.write({
      id: input.comment.id,
      body: input.comment.body,
      writtenWith: input.writtenWith,
      author: input.author,
      at: input.at,
    });
    const thread = new CommentThreadAggregate({
      id: input.id,
      props: {
        orgId: input.author.orgId,
        owner: input.author.owner,
        visibility: "organization",
        taskId: input.taskId,
        path: input.path,
        anchor: new CommentAnchorVO(input.anchor),
        resolvedAt: null,
        resolvedBy: null,
        deletedAt: null,
        comments: [first],
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
    thread.#markChanged(thread.id);
    thread.#markChanged(first.id);
    return thread;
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

  public get taskId(): string {
    return this.props.taskId;
  }

  public get path(): string {
    return this.props.path;
  }

  public get anchor(): CommentAnchorVO {
    return this.props.anchor;
  }

  public get resolvedAt(): Date | null {
    return this.props.resolvedAt;
  }

  public get resolvedBy(): string | null {
    return this.props.resolvedBy;
  }

  public get deletedAt(): Date | null {
    return this.props.deletedAt;
  }

  public get removed(): boolean {
    return this.props.deletedAt !== null;
  }

  public get emptied(): boolean {
    const { comments } = this.props;
    return comments.length > 0 && comments.every((comment) => comment.deleted);
  }

  public get comments(): readonly CommentEntity[] {
    return this.props.comments;
  }

  public get shownComments(): readonly CommentEntity[] {
    const { comments } = this.props;
    return comments.filter(
      (comment, index) =>
        !comment.deleted ||
        comments.slice(index + 1).some((later) => !later.deleted),
    );
  }

  public get changed(): ReadonlySet<string> {
    return this.#changed;
  }

  public writtenIn(orgId: string): void {
    this.props.orgId = orgId;
  }

  public reply(input: ReplyInput): void {
    if (this.props.comments.some((comment) => comment.id === input.id)) {
      return;
    }
    this.props.comments.push(CommentEntity.write(input));
    this.#markChanged(input.id);
  }

  public editComment(input: EditCommentInput): void {
    const comment = this.#ownLiveComment(input.commentId, input.by);
    comment.edit(input);
    this.#markChanged(comment.id);
  }

  public deleteComment(input: DeleteCommentInput): void {
    const comment = this.#ownLiveComment(input.commentId, input.by);
    comment.delete(input.at);
    this.#markChanged(comment.id);
    if (this.emptied) {
      this.props.deletedAt = input.at;
      this.touch(input.at);
      this.#markChanged(this.id);
    }
  }

  public resolve(by: string, at: Date): void {
    if (this.props.resolvedAt !== null) {
      return;
    }
    this.props.resolvedAt = at;
    this.props.resolvedBy = by;
    this.touch(at);
    this.#markChanged(this.id);
  }

  public reopen(at: Date): void {
    if (this.props.resolvedAt === null) {
      return;
    }
    this.props.resolvedAt = null;
    this.props.resolvedBy = null;
    this.touch(at);
    this.#markChanged(this.id);
  }

  #ownLiveComment(commentId: string, by: string): CommentEntity {
    const comment = this.props.comments.find(
      (each) => each.id === commentId && !each.deleted,
    );
    if (comment === undefined) {
      throw new CommentNotFoundException("the comment is not here");
    }
    if (comment.owner !== by) {
      throw new CommentNotTheAuthorException(
        "only its author changes a comment",
      );
    }
    return comment;
  }

  #markChanged(id: string): void {
    this.#changed.add(id);
  }
}
