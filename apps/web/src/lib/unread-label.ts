import { formatCount } from "~/lib/count";

export type Waiting = { comments: number; sessions: number; steps: number };

function unreadCommentsLabel(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "unread comment" : "unread comments"}`;
}

function sessionsLabel(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "session needs you" : "sessions need you"}`;
}

function stepsLabel(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "step needs you" : "steps need you"}`;
}

export function waitingCount({ comments, sessions, steps }: Waiting): number {
  return comments + sessions + steps;
}

export function waitingLabel({ comments, sessions, steps }: Waiting): string {
  return [
    comments > 0 ? unreadCommentsLabel(comments) : null,
    sessions > 0 ? sessionsLabel(sessions) : null,
    steps > 0 ? stepsLabel(steps) : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

export function waitingName(waiting: Waiting): string {
  const label = waitingLabel(waiting);
  const kinds = [waiting.comments, waiting.sessions, waiting.steps].filter(
    (count) => count > 0,
  ).length;
  return kinds > 1
    ? `${formatCount(waitingCount(waiting))} waiting: ${label}`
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
