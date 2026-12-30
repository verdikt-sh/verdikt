export interface SentNotificationResponseDto {
  callId: string;
  event: string;
  isTest: boolean;
  title: string;
  sentAt: string;
  endedAt: string | null;
  outcome:
    | "sending"
    | "waiting"
    | "sent"
    | "failed"
    | "stopped"
    | "interrupted";
  failure: string | null;
  choice: string | null;
  reply: string | null;
}

export interface ListSentNotificationsResponseDto {
  sent: SentNotificationResponseDto[];
}
