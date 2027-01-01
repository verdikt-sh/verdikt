import type { INestApplicationContext } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { uuidV7From } from "@repo/core/libs/ids/uuid-v7";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import {
  SessionEventLogService,
  type SessionEventRecord,
} from "@repo/core/modules/session/services/session-event-log/session-event-log.service";

export async function writeSessionEvent(
  module: TestingModule,
  record: SessionEventRecord,
): Promise<void> {
  const log = module.get(SessionEventLogService);
  log.record(record);
  await log.beforeApplicationShutdown();
}

export async function recordSessionEvents(
  app: INestApplicationContext,
  { sessionId, count, at }: { sessionId: string; count: number; at: Date },
): Promise<void> {
  const db = app.get<symbol, SessionDb>(SESSION_DB, { strict: false });
  for (let n = 1; n <= count; n += 1) {
    await db
      .insertInto("session_event")
      .values({
        id: `${uuidV7From(at)}-${String(n).padStart(4, "0")}-${sessionId}`,
        session_id: sessionId,
        conversation_id: null,
        n,
        event: "Stop",
        status: "idle",
        payload_json: "{}",
        payload_bytes: 2,
        created_at: at,
        updated_at: at,
      })
      .execute();
  }
}
