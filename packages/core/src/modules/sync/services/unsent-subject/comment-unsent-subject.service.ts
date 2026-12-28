import { Injectable } from "@nestjs/common";
import {
  deletesRow,
  type SyncOutboxEntry,
} from "@repo/core/libs/sync/sync-outbox";
import {
  type CommentSaveArgs,
  CommentService,
} from "@repo/core/modules/comment/comment.service";
import { UnsentArgsService } from "@repo/core/modules/sync/services/unsent-args/unsent-args.service";
import type {
  UnsentParent,
  UnsentSubject,
  UnsentSubjectPort,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";
import { z } from "zod";

const ARGS = z.object({
  threadId: z.string(),
  body: z.string(),
}) satisfies z.ZodType<Pick<CommentSaveArgs, "threadId" | "body">>;

@Injectable()
export class CommentUnsentSubjectService implements UnsentSubjectPort {
  public constructor(
    private readonly comments: CommentService,
    private readonly args: UnsentArgsService,
  ) {}

  public parentOf(entry: SyncOutboxEntry): UnsentParent | null {
    const read = this.args.read(ARGS, entry);
    return read === null
      ? null
      : { name: "commentThread.save", rowId: read.threadId };
  }

  public async describe(
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlyMap<string, UnsentSubject>> {
    const read = entries.map((entry) => ({
      entry,
      said: this.args.read(ARGS, entry),
    }));
    const threads = await this.comments.threadTexts([
      ...new Set(read.flatMap(({ said }) => said?.threadId ?? [])),
    ]);
    return new Map(
      read.map(({ entry, said }) => {
        const thread = threads.get(said?.threadId ?? "");
        return [
          entry.args.id,
          {
            kind: "comment",
            taskId: thread?.taskId ?? null,
            title: said?.body ?? "",
            path: thread?.path ?? null,
            threadId: said?.threadId ?? null,
            copies: said !== null && said.body !== "" && !deletesRow(entry),
          },
        ];
      }),
    );
  }

  public textOf(entry: SyncOutboxEntry): Promise<string | null> {
    return Promise.resolve(this.args.read(ARGS, entry)?.body ?? null);
  }
}
