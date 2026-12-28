import { Injectable } from "@nestjs/common";
import type { SyncOutboxEntry } from "@repo/core/libs/sync/sync-outbox";
import { UnsentArgsService } from "@repo/core/modules/sync/services/unsent-args/unsent-args.service";
import type {
  UnsentParent,
  UnsentSubject,
  UnsentSubjectPort,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";
import { labelText } from "@repo/sdk/label";
import { z } from "zod";

const ARGS = z.object({ key: z.string(), value: z.string().nullable() });

@Injectable()
export class LabelNameUnsentSubjectService implements UnsentSubjectPort {
  public constructor(private readonly args: UnsentArgsService) {}

  public parentOf(): UnsentParent | null {
    return null;
  }

  public describe(
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlyMap<string, UnsentSubject>> {
    return Promise.resolve(
      new Map(
        entries.map((entry) => [
          entry.args.id,
          {
            kind: "label-name",
            taskId: null,
            title: this.titleOf(entry),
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

  private titleOf(entry: SyncOutboxEntry): string {
    const args = this.args.read(ARGS, entry);
    return args === null ? "" : labelText(args);
  }
}
