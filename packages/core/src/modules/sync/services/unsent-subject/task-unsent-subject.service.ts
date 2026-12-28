import { Injectable } from "@nestjs/common";
import {
  deletesRow,
  type SyncOutboxEntry,
} from "@repo/core/libs/sync/sync-outbox";
import { UnsentArgsService } from "@repo/core/modules/sync/services/unsent-args/unsent-args.service";
import type {
  UnsentParent,
  UnsentSubject,
  UnsentSubjectPort,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";
import type { TaskSaveArgs } from "@repo/core/modules/task/task.service";
import { z } from "zod";

const ARGS = z.object({ title: z.string() }) satisfies z.ZodType<
  Pick<TaskSaveArgs, "title">
>;

@Injectable()
export class TaskUnsentSubjectService implements UnsentSubjectPort {
  public constructor(private readonly args: UnsentArgsService) {}

  public parentOf(): UnsentParent | null {
    return null;
  }

  public describe(
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlyMap<string, UnsentSubject>> {
    return Promise.resolve(
      new Map(
        entries.map((entry) => {
          const title = this.titleOf(entry);
          return [
            entry.args.id,
            {
              kind: "task",
              taskId: entry.args.id,
              title: title ?? "",
              path: null,
              threadId: null,
              copies: title !== null && !deletesRow(entry),
            },
          ];
        }),
      ),
    );
  }

  public textOf(entry: SyncOutboxEntry): Promise<string | null> {
    return Promise.resolve(this.titleOf(entry));
  }

  private titleOf(entry: SyncOutboxEntry): string | null {
    return this.args.read(ARGS, entry)?.title ?? null;
  }
}
