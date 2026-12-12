import type { TestingModule } from "@nestjs/testing";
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
