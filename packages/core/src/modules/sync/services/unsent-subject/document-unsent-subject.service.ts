import { Injectable } from "@nestjs/common";
import type { SyncOutboxEntry } from "@repo/core/libs/sync/sync-outbox";
import type { DocumentSaveArgs } from "@repo/core/modules/shareable-document/shareable-document.service";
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
}) satisfies z.ZodType<Pick<DocumentSaveArgs, "taskId" | "path">>;

@Injectable()
export class DocumentUnsentSubjectService implements UnsentSubjectPort {
  public constructor(private readonly args: UnsentArgsService) {}

  public parentOf(entry: SyncOutboxEntry): UnsentParent | null {
    const read = this.args.read(ARGS, entry);
    return read === null ? null : { name: "task.save", rowId: read.taskId };
  }

  public describe(
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlyMap<string, UnsentSubject>> {
    return Promise.resolve(
      new Map(
        entries.map((entry) => {
          const read = this.args.read(ARGS, entry);
          return [
            entry.args.id,
            {
              kind: "document",
              taskId: read?.taskId ?? null,
              title: read?.path.split("/").at(-1) ?? "",
              path: read?.path ?? null,
              threadId: null,
              copies: false,
            },
          ];
        }),
      ),
    );
  }

  public textOf(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
