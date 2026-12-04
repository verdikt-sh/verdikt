import { formatCount } from "~/lib/count";

export type Waiting = { comments: number; sessions: number };

function unreadCommentsLabel(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "unread comment" : "unread comments"}`;
}

function sessionsLabel(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "session needs you" : "sessions need you"}`;
}

export function waitingLabel({ comments, sessions }: Waiting): string {
  return [
    comments > 0 ? unreadCommentsLabel(comments) : null,
    sessions > 0 ? sessionsLabel(sessions) : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

export function waitingName(waiting: Waiting): string {
  const label = waitingLabel(waiting);
  return waiting.comments > 0 && waiting.sessions > 0
    ? `${formatCount(waiting.comments + waiting.sessions)} waiting: ${label}`
    : label;
}

export function openCommentsLabel({
  open,
  unread,
}: {
  open: number;
  unread: number;
}): string {
  const opened = `${formatCount(open)} ${open === 1 ? "open comment" : "open comments"}`;
  return unread > 0 ? `${opened} · ${formatCount(unread)} unread` : opened;
}
