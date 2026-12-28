import { join } from "node:path";

import type { DynamicModule, INestApplicationContext } from "@nestjs/common";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import type { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import type { FakeNotifierAdapter } from "@repo/core/modules/notification/adapters/notifier/fake-notifier.adapter";
import { NOTIFIER_PORT } from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import { CoreNotificationModule } from "@repo/core/modules/notification/notification.module";
import { StepNotificationService } from "@repo/core/modules/notification/services/step-notification/step-notification.service";
import { SILENT_DELEGATES } from "@repo/core/test-utils/silent-notifications";
import { bootTeam, type TeamBed } from "@repo/core/test-utils/team-testing";

export interface NotificationBed extends TeamBed {
  notifier: FakeNotifierAdapter;
}

export function fakeNotifications(): DynamicModule {
  return CoreNotificationModule.forRoot({
    notifier: SILENT_DELEGATES,
    sayStorageAlert: ({ subject, percent }) => ({
      title: `${subject} at ${percent}%`,
      deadline: null,
      consequence: "The oldest goes.",
    }),
  });
}

export function notifierOf(
  module: Pick<INestApplicationContext, "get">,
): FakeNotifierAdapter {
  return module.get<symbol, FakeNotifierAdapter>(NOTIFIER_PORT);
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
    imports: [fakeNotifications()],
  });
  return {
    ...bed,
    notifier: notifierOf(bed.module),
  };
}

export function tellFlowRunEnded(
  app: INestApplicationContext,
  event: FlowRunEndedEvent,
): Promise<void> {
  return app.get(StepNotificationService).handle(event);
}
