import { Injectable } from "@nestjs/common";
import {
  deletesRow,
  type SyncOutboxEntry,
} from "@repo/core/libs/sync/sync-outbox";
import {
  CommentService,
  type CommentThreadSaveArgs,
} from "@repo/core/modules/comment/comment.service";
import { UnsentArgsService } from "@repo/core/modules/sync/services/unsent-args/unsent-args.service";
import type {
  UnsentParent,
  UnsentSubject,
  UnsentSubjectPort,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";
import { z } from "zod";

const ARGS = z.object({
  taskId: z.string(),
  path: z.string(),
  anchor: z.object({ exact: z.string() }),
}) satisfies z.ZodType<
  Pick<CommentThreadSaveArgs, "taskId" | "path"> & {
    anchor: Pick<CommentThreadSaveArgs["anchor"], "exact">;
  }
>;

@Injectable()
export class ThreadUnsentSubjectService implements UnsentSubjectPort {
  public constructor(
    private readonly comments: CommentService,
    private readonly args: UnsentArgsService,
  ) {}

  public parentOf(entry: SyncOutboxEntry): UnsentParent | null {
    const read = this.args.read(ARGS, entry);
    return read === null ? null : { name: "task.save", rowId: read.taskId };
  }

  public async describe(
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlyMap<string, UnsentSubject>> {
    const threads = await this.comments.threadTexts(
      entries.map(({ args }) => args.id),
    );
    return new Map(
      entries.map((entry) => {
        const { id } = entry.args;
        const read = this.args.read(ARGS, entry);
        return [
          id,
          {
            kind: "thread",
            taskId: read?.taskId ?? null,
            title: threads.get(id)?.bodies[0] ?? read?.anchor.exact ?? "",
            path: read?.path ?? null,
            threadId: id,
            copies: read !== null && !deletesRow(entry),
          },
        ];
      }),
    );
  }

  public async textOf(entry: SyncOutboxEntry): Promise<string | null> {
    const { id } = entry.args;
    const thread = (await this.comments.threadTexts([id])).get(id);
    const passage =
      thread?.passage ?? this.args.read(ARGS, entry)?.anchor.exact;
    return passage === undefined
      ? null
      : [
          `> ${passage.replaceAll("\n", "\n> ")}`,
          ...(thread?.bodies ?? []),
        ].join("\n\n");
  }
}
