import { cutOnWord } from "@repo/core/libs/text/short-text";
import { NOTIFICATION_BODY_LIMIT } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";

export function shownInNotification(sentence: string): string {
  return cutOnWord(sentence, NOTIFICATION_BODY_LIMIT);
}
