import { readFile } from "node:fs/promises";

import type { ClockService } from "@repo/core/modules/clock/clock.service";
import type { SyncProgress } from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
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

const fakeSyncScriptSchema = z.object({
  upload: z.object({ tasks: sentSchema, documents: sentSchema }).nullable(),
  waiting: z.number().int().nonnegative().default(0),
  behind: z.boolean().default(false),
  lastSyncedAt: z.iso.datetime().nullable().default(null),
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

function playedOf({
  upload,
  waiting,
  behind,
  lastSyncedAt,
}: FakeSyncScript): SyncProgress {
  const finished =
    upload !== null &&
    upload.tasks.sent >= upload.tasks.total &&
    upload.documents.sent >= upload.documents.total;
  return {
    upload: finished ? null : upload,
    waiting,
    pending: waiting > 0,
    behind,
    lastSyncedAt,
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
      this.script(),
    ]);
    return { ...status, played: script === null ? null : playedOf(script) };
  }

  private async script(): Promise<FakeSyncScript | null> {
    try {
      return fakeSyncScriptSchema.parse(
        JSON.parse(await readFile(this.scriptFile, "utf8")),
      );
    } catch {
      return null;
    }
  }
}
