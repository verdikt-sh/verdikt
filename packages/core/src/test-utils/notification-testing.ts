import { join } from "node:path";

import type { INestApplicationContext } from "@nestjs/common";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import type { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import type { FakeNotifierAdapter } from "@repo/core/modules/notification/adapters/notifier/fake-notifier.adapter";
import { NOTIFIER_PORT } from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import { CoreNotificationModule } from "@repo/core/modules/notification/notification.module";
import type { NotifierDelegates } from "@repo/core/modules/notification/notification.service";
import { StepNotificationService } from "@repo/core/modules/notification/services/step-notification/step-notification.service";
import { bootTeam, type TeamBed } from "@repo/core/test-utils/team-testing";

export const SILENT_DELEGATES: NotifierDelegates = {
  notify: () => Promise.resolve(),
  test: () => Promise.resolve("unknown" as const),
  openSystemSettings: () => Promise.resolve(),
  clear: () => Promise.resolve(),
  permission: () => "unknown" as const,
};

export interface NotificationBed extends TeamBed {
  notifier: FakeNotifierAdapter;
}

export async function bootNotifications(
  directory: string,
  { onDisk = false }: { onDisk?: boolean } = {},
): Promise<NotificationBed> {
  const bed = await bootTeam({
    directory,
    dialect: onDisk
      ? new SqliteDatabaseDialectAdapter({
          filename: join(directory, "verdikt.db"),
        })
      : undefined,
    imports: [
      CoreNotificationModule.forRoot({
        notifier: SILENT_DELEGATES,
        sayStorageAlert: ({ subject, percent }) => ({
          title: `${subject} at ${percent}%`,
          deadline: null,
          consequence: "The oldest goes.",
        }),
      }),
    ],
  });
  return {
    ...bed,
    notifier: bed.module.get<symbol, FakeNotifierAdapter>(NOTIFIER_PORT),
  };
}

export function tellFlowRunEnded(
  app: INestApplicationContext,
  event: FlowRunEndedEvent,
): Promise<void> {
  return app.get(StepNotificationService).handle(event);
}
