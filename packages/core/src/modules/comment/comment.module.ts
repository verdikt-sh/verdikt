import { Module } from "@nestjs/common";
import { CreateCommentThreadCommandHandler } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command-handler";
import { DeleteCommentCommandHandler } from "@repo/core/modules/comment/commands/delete-comment/delete-comment.command-handler";
import { EditCommentCommandHandler } from "@repo/core/modules/comment/commands/edit-comment/edit-comment.command-handler";
import { MarkCommentThreadReadCommandHandler } from "@repo/core/modules/comment/commands/mark-comment-thread-read/mark-comment-thread-read.command-handler";
import { MarkCommentUnreadCommandHandler } from "@repo/core/modules/comment/commands/mark-comment-unread/mark-comment-unread.command-handler";
import { MarkCommentsReadCommandHandler } from "@repo/core/modules/comment/commands/mark-comments-read/mark-comments-read.command-handler";
import { ReopenCommentThreadCommandHandler } from "@repo/core/modules/comment/commands/reopen-comment-thread/reopen-comment-thread.command-handler";
import { ReplyToCommentThreadCommandHandler } from "@repo/core/modules/comment/commands/reply-to-comment-thread/reply-to-comment-thread.command-handler";
import { ResolveCommentThreadCommandHandler } from "@repo/core/modules/comment/commands/resolve-comment-thread/resolve-comment-thread.command-handler";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { CommentThreadRepository } from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository";
import { COMMENT_THREAD_REPOSITORY } from "@repo/core/modules/comment/database/comment-thread/comment-thread.repository.port";
import { COMMENT_DB } from "@repo/core/modules/comment/database/comment.tables";
import { CommentArrivalDomainService } from "@repo/core/modules/comment/domain/services/comment-arrival/comment-arrival.domain-service";
import { CountOpenCommentThreadsQueryHandler } from "@repo/core/modules/comment/queries/count-open-comment-threads/count-open-comment-threads.query-handler";
import { GetCommentAuthorQueryHandler } from "@repo/core/modules/comment/queries/get-comment-author/get-comment-author.query-handler";
import { HasMemberCommentsQueryHandler } from "@repo/core/modules/comment/queries/has-member-comments/has-member-comments.query-handler";
import { ListCommentThreadsQueryHandler } from "@repo/core/modules/comment/queries/list-comment-threads/list-comment-threads.query-handler";
import { ListTaskCommentThreadsQueryHandler } from "@repo/core/modules/comment/queries/list-task-comment-threads/list-task-comment-threads.query-handler";
import { ListUnreadCommentsQueryHandler } from "@repo/core/modules/comment/queries/list-unread-comments/list-unread-comments.query-handler";
import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";
import { CommentCountService } from "@repo/core/modules/comment/services/comment-count/comment-count.service";
import { CommentFollowService } from "@repo/core/modules/comment/services/comment-follow/comment-follow.service";
import { CommentOutboxQueueService } from "@repo/core/modules/comment/services/comment-outbox-queue/comment-outbox-queue.service";
import { CommentOutboxService } from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.service";
import { CommentOwnerService } from "@repo/core/modules/comment/services/comment-owner/comment-owner.service";
import { CommentReadService } from "@repo/core/modules/comment/services/comment-read/comment-read.service";
import { CommentResolutionOutboxService } from "@repo/core/modules/comment/services/comment-resolution-outbox/comment-resolution-outbox.service";
import { CommentThreadOutboxService } from "@repo/core/modules/comment/services/comment-thread-outbox/comment-thread-outbox.service";
import { CommentThreadTextService } from "@repo/core/modules/comment/services/comment-thread-text/comment-thread-text.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";

@Module({
  imports: [CoreDeviceStorageModule, CorePreferenceModule, CoreTaskModule],
  providers: [
    CoreDatabaseModule.provideTables(COMMENT_DB),
    CoreDeviceStorageModule.keepsTables("member-rows", [
      "member_comment_thread",
      "member_comment",
    ]),
    { provide: COMMENT_THREAD_REPOSITORY, useClass: CommentThreadRepository },
    CommentAuthorService,
    CommentFollowService,
    CommentOwnerService,
    CommentOutboxQueueService,
    CommentThreadOutboxService,
    CommentOutboxService,
    CommentResolutionOutboxService,
    CommentCountService,
    CommentThreadTextService,
    CommentArrivalDomainService,
    CommentReadService,
    ListCommentThreadsQueryHandler,
    ListTaskCommentThreadsQueryHandler,
    GetCommentAuthorQueryHandler,
    CreateCommentThreadCommandHandler,
    ReplyToCommentThreadCommandHandler,
    EditCommentCommandHandler,
    DeleteCommentCommandHandler,
    ResolveCommentThreadCommandHandler,
    ReopenCommentThreadCommandHandler,
    MarkCommentThreadReadCommandHandler,
    MarkCommentUnreadCommandHandler,
    MarkCommentsReadCommandHandler,
    CountOpenCommentThreadsQueryHandler,
    HasMemberCommentsQueryHandler,
    ListUnreadCommentsQueryHandler,
    CommentService,
  ],
  exports: [CommentService],
})
export class CoreCommentModule {}
