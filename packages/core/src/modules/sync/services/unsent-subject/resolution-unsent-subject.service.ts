import { Injectable } from "@nestjs/common";
import type { SyncOutboxEntry } from "@repo/core/libs/sync/sync-outbox";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import type {
  UnsentParent,
  UnsentSubject,
  UnsentSubjectPort,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";

@Injectable()
export class ResolutionUnsentSubjectService implements UnsentSubjectPort {
  public constructor(private readonly comments: CommentService) {}

  public parentOf({ args }: SyncOutboxEntry): UnsentParent {
    return { name: "commentThread.save", rowId: args.id };
  }

  public async describe(
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlyMap<string, UnsentSubject>> {
    const threads = await this.comments.threadTexts(
      entries.map(({ args }) => args.id),
    );
    return new Map(
      entries.map(({ args: { id } }) => {
        const thread = threads.get(id);
        return [
          id,
          {
            kind: "resolution",
            taskId: thread?.taskId ?? null,
            title: thread?.passage ?? "",
            path: thread?.path ?? null,
            threadId: id,
            copies: false,
          },
        ];
      }),
    );
  }

  public textOf(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
