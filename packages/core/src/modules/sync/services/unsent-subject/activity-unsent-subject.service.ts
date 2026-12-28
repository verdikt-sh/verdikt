import { Injectable } from "@nestjs/common";
import type { SyncOutboxEntry } from "@repo/core/libs/sync/sync-outbox";
import type {
  UnsentParent,
  UnsentSubject,
  UnsentSubjectPort,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";

@Injectable()
export class ActivityUnsentSubjectService implements UnsentSubjectPort {
  public parentOf({ args }: SyncOutboxEntry): UnsentParent {
    return { name: "task.save", rowId: args.id };
  }

  public describe(
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlyMap<string, UnsentSubject>> {
    return Promise.resolve(
      new Map(
        entries.map(({ args: { id } }) => [
          id,
          {
            kind: "activity",
            taskId: id,
            title: "",
            path: null,
            threadId: null,
            copies: false,
          },
        ]),
      ),
    );
  }

  public textOf(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
