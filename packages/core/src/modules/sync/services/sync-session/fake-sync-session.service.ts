import { readFile } from "node:fs/promises";

import type { ClockService } from "@repo/core/modules/clock/clock.service";
import type { SyncProgress } from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import {
  UNSENT_KINDS,
  UNSENT_REASONS,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import {
  type SyncLogging,
  type SyncPreferences,
  type SyncServer,
  SyncSessionService,
} from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import type { SyncSessionStatus } from "@repo/core/modules/sync/services/sync-session/sync-session.types";
import { z } from "zod";

const sentSchema = z.object({
  sent: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

const unsentItemSchema = z.object({
  id: z.string(),
  kind: z.enum(UNSENT_KINDS),
  rowId: z.string(),
  taskId: z.string().nullable().default(null),
  taskTitle: z.string().nullable().default(null),
  title: z.string(),
  path: z.string().nullable().default(null),
  threadId: z.string().nullable().default(null),
  deleted: z.boolean().default(false),
  reason: z.enum(UNSENT_REASONS),
  since: z.iso.datetime(),
  nextAttemptAt: z.iso.datetime().nullable().default(null),
  retries: z.boolean().default(true),
  retryable: z.boolean().default(true),
  copies: z.boolean().default(false),
  inside: z.number().int().nonnegative().default(0),
  tooLarge: z
    .object({
      size: z.number().int().nonnegative(),
      maxBytes: z.number().int().nonnegative().nullable(),
    })
    .nullable()
    .default(null),
});

const fakeSyncScriptSchema = z.object({
  upload: z
    .object({
      again: z.boolean().default(false),
      tasks: sentSchema,
      documents: sentSchema,
    })
    .nullable(),
  waiting: z.number().int().nonnegative().default(0),
  behind: z.boolean().default(false),
  live: z.boolean().default(true),
  lastSyncedAt: z.iso.datetime().nullable().default(null),
  unsent: z.array(unsentItemSchema).default([]),
  trouble: z.boolean().default(false),
  unsentElsewhere: z
    .array(z.object({ orgId: z.string(), count: z.number().int().positive() }))
    .default([]),
  restored: z
    .object({ orgId: z.string(), at: z.iso.datetime() })
    .nullable()
    .default(null),
});

type FakeSyncScript = z.infer<typeof fakeSyncScriptSchema>;

export type FakeSyncScriptInput = z.input<typeof fakeSyncScriptSchema>;

export interface FakeSyncSessionInput {
  server: SyncServer;
  preferences: SyncPreferences;
  clock: ClockService;
  logging: SyncLogging;
  scriptFile: string;
}

export async function readFakeSyncScript(
  scriptFile: string,
): Promise<FakeSyncScript | null> {
  try {
    return fakeSyncScriptSchema.parse(
      JSON.parse(await readFile(scriptFile, "utf8")),
    );
  } catch {
    return null;
  }
}

function playedOf(
  {
    upload,
    waiting,
    behind,
    live,
    lastSyncedAt,
    unsent,
    trouble,
    unsentElsewhere,
    restored,
  }: FakeSyncScript,
  shown: string | null,
): SyncProgress {
  const finished =
    upload !== null &&
    upload.tasks.sent >= upload.tasks.total &&
    upload.documents.sent >= upload.documents.total;
  return {
    upload: finished ? null : upload,
    waiting,
    pending: waiting > 0 && !trouble,
    behind,
    live,
    lastSyncedAt,
    unsent: {
      count: shown === null ? 0 : unsent.length,
      waiting: shown === null ? 0 : waiting,
      version: unsent.length,
      trouble: shown !== null && trouble,
    },
    unsentElsewhere: unsentElsewhere.filter(({ orgId }) => orgId !== shown),
    restored,
  };
}

export class FakeSyncSessionService extends SyncSessionService {
  private readonly scriptFile: string;

  public constructor({
    server,
    preferences,
    clock,
    logging,
    scriptFile,
  }: FakeSyncSessionInput) {
    super(server, preferences, clock, logging);
    this.scriptFile = scriptFile;
  }

  public override async status(
    orgId: string | null,
  ): Promise<SyncSessionStatus> {
    const [status, script] = await Promise.all([
      super.status(orgId),
      readFakeSyncScript(this.scriptFile),
    ]);
    return {
      ...status,
      played: script === null ? null : playedOf(script, orgId),
    };
  }
}
