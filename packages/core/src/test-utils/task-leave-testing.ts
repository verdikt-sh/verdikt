import type { INestApplicationContext } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { vi } from "vitest";

export function leaveWhileSessionStarts(
  app: INestApplicationContext,
  orgId: string,
): void {
  const sessions = app.get(SessionService);
  const preferences = app.get(PreferenceService);
  const create = sessions.create.bind(sessions);
  vi.spyOn(sessions, "create").mockImplementationOnce(async (input) => {
    await preferences.detachOrganisation(orgId);
    await app
      .get(TaskService)
      .leaveOrganisation(
        orgId,
        await preferences.localIdentity(app.get(ClockService).now()),
      );
    return create(input);
  });
}
