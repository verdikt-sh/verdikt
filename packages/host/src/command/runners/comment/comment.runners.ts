import type { RunnersOf } from "@repo/host/command/command-plan";
import { CommentAddRunner } from "@repo/host/command/runners/comment/comment-add.runner";
import { CommentDeleteRunner } from "@repo/host/command/runners/comment/comment-delete.runner";
import { CommentEditRunner } from "@repo/host/command/runners/comment/comment-edit.runner";
import { CommentListRunner } from "@repo/host/command/runners/comment/comment-list.runner";
import { CommentReadRunner } from "@repo/host/command/runners/comment/comment-read.runner";
import { CommentReplyRunner } from "@repo/host/command/runners/comment/comment-reply.runner";
import { CommentSettleRunner } from "@repo/host/command/runners/comment/comment-settle.runner";
import { CommentUnreadRunner } from "@repo/host/command/runners/comment/comment-unread.runner";

export const commentRunners: RunnersOf<"comment"> = {
  "comment list": new CommentListRunner(),
  "comment add": new CommentAddRunner(),
  "comment reply": new CommentReplyRunner(),
  "comment edit": new CommentEditRunner(),
  "comment delete": new CommentDeleteRunner(),
  "comment resolve": new CommentSettleRunner("comment.resolve"),
  "comment reopen": new CommentSettleRunner("comment.reopen"),
  "comment mark-read": new CommentReadRunner(),
  "comment mark-unread": new CommentUnreadRunner(),
};
