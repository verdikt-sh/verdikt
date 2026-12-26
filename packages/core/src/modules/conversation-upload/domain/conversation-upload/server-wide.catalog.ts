import {
  ServerAppTooOldException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";

export const SERVER_WIDE = [
  ServerUnreachableException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerAppTooOldException,
  ServerTooOldException,
] as const;
