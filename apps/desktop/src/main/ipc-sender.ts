import type { Logger } from "@repo/logging/logger";
import type { IpcMainEvent } from "electron";

type SentRequest = {
  event: Pick<IpcMainEvent, "sender" | "senderFrame">;
  request: string;
};

type SenderCheck = {
  logger: Pick<Logger, "warn">;
  isTrustedOrigin(origin: string): boolean;
};

export function isTrustedSender(
  { event, request }: SentRequest,
  check: SenderCheck,
): boolean {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) {
    check.logger.warn(`${request} from a subframe refused`);
    return false;
  }
  if (!check.isTrustedOrigin(frame.origin)) {
    check.logger.warn(`${request} from an untrusted origin refused`, {
      origin: frame.origin,
    });
    return false;
  }
  return true;
}
