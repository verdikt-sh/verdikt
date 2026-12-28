import type { CommentAnchorUnit } from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";

export interface CommentAuthorResponseDto {
  id: string;
  name: string;
}

export interface CommentAnchorResponseDto {
  unit: CommentAnchorUnit;
  exact: string;
  prefix: string | null;
  suffix: string | null;
}

export interface CommentResponseDto {
  id: string;
  author: CommentAuthorResponseDto;
  body: string;
  writtenWith: string | null;
  createdAt: Date;
  editedAt: Date | null;
  deleted: boolean;
}

export interface CommentThreadResponseDto {
  id: string;
  taskId: string;
  path: string;
  anchor: CommentAnchorResponseDto;
  createdAt: Date;
  resolvedAt: Date | null;
  comments: CommentResponseDto[];
}
