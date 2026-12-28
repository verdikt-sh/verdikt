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
import { z } from "zod";

const ARGS = z.object({ name: z.string(), launchText: z.string().nullish() });

@Injectable()
export class AutomationUnsentSubjectService implements UnsentSubjectPort {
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
          const name = this.nameOf(entry);
          return [
            entry.args.id,
            {
              kind: "automation",
              taskId: null,
              title: name ?? "",
              path: null,
              threadId: null,
              copies: name !== null && !deletesRow(entry),
            },
          ];
        }),
      ),
    );
  }

  public textOf(entry: SyncOutboxEntry): Promise<string | null> {
    const args = this.args.read(ARGS, entry);
    return Promise.resolve(
      args === null
        ? null
        : [args.name, args.launchText].filter(Boolean).join("\n\n"),
    );
  }

  private nameOf(entry: SyncOutboxEntry): string | null {
    return this.args.read(ARGS, entry)?.name ?? null;
  }
}
