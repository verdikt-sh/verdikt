import type { INestApplicationContext } from "@nestjs/common";
import { SessionCreationService } from "@repo/core/modules/session/services/session-creation/session-creation.service";
import type { SessionService } from "@repo/core/modules/session/session.service";

export function sessionCreationOf(
  app: Pick<INestApplicationContext, "get">,
): Pick<SessionService, "create"> {
  return app.get(SessionCreationService);
}
