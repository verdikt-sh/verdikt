import type { INestApplicationContext } from "@nestjs/common";
import { SessionOpeningService } from "@repo/core/modules/session/services/session-opening/session-opening.service";
import type { SessionService } from "@repo/core/modules/session/session.service";

export function sessionCreationOf(
  app: Pick<INestApplicationContext, "get">,
): Pick<SessionService, "create"> {
  return app.get(SessionOpeningService);
}
