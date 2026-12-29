import type { NotificationEventName } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import type { NotifierToolSends } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import type { NotifierTool } from "@repo/core/modules/tool/tool.service";

export interface OfferedNotifierToolResponseDto {
  name: string;
  description: string | null;
  trust: NotifierTool["trust"];
  problem: string | null;
  fingerprint: string;
  secrets: string[];
  canChoose: boolean;
  canReply: boolean;
}

export interface NotifierToolResponseDto {
  name: string;
  sends: NotifierToolSends;
  answers: boolean;
  replies: boolean;
  mutedRepos: string[];
  events: NotificationEventName[];
  found: OfferedNotifierToolResponseDto | null;
  lastFailure: { at: string; reason: string | null; isTest: boolean } | null;
}

export interface GetNotificationPlacesResponseDto {
  deviceEvents: NotificationEventName[];
  tools: NotifierToolResponseDto[];
  offered: OfferedNotifierToolResponseDto[];
}
