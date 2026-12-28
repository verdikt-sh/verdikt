import type { UnsentItem, UnsentReason } from "@repo/sdk";

import { formatBytes } from "~/lib/format";

const REASONS: Record<UnsentReason, string> = {
  "server-error": "The server could not save it.",
  timeout: "The server did not answer in time.",
  rejected: "The server did not accept it.",
  unreadable: "Verdikt could not read it on this device.",
  "parent-missing": "The server does not have what it belongs to yet.",
  "content-missing": "The server did not get the file.",
  "not-owner": "It belongs to another member on {server}.",
  "not-understood":
    "{server} does not know this kind of change. It may need an update.",
  invalid:
    "The server cannot read this change. Edit it, or report the problem.",
  "too-large": "It is too large to send. Make it shorter.",
  overtaken:
    "Your team has a newer version, so this one stays here. Copy what you need from it.",
};

const KEEPS_TRYING = "Verdikt keeps trying.";

const OFFLINE = "You are offline.";

const LEAVES_LATER = "It leaves when the server is back.";

const STILL_THERE = "Your team can still see it.";

export const UNSENT_TEXTS = {
  mark: "Not sent",
  trouble: "The server has trouble saving",
  elsewhere: "Not sent in another space",
  inTask: "Something here is not sent",
  triedAgain: "Tried again just now.",
  unread: "The list could not be read.",
} as const;

type UnsentPlace = { server: string; organisation: string; offline: boolean };

function tooLargeText(
  { size, maxBytes }: NonNullable<UnsentItem["tooLarge"]>,
  organisation: string,
): string {
  const weighs = formatBytes(size);
  const limit = maxBytes === null ? null : formatBytes(maxBytes);
  const over =
    limit === null
      ? `It is ${weighs}, more than ${organisation} keeps.`
      : `It is ${limit === weighs ? "just" : `${weighs},`} over the ${limit} ${organisation} keeps.`;
  return `${over} Make it smaller, or ask an admin to raise the limit.`;
}

export function unsentReasonText(
  {
    reason,
    retries,
    retryable,
    deleted,
    tooLarge,
  }: Pick<
    UnsentItem,
    "reason" | "retries" | "retryable" | "deleted" | "tooLarge"
  >,
  { server, organisation, offline }: UnsentPlace,
): string {
  if (tooLarge !== null) {
    return tooLargeText(tooLarge, organisation);
  }
  if (offline && retries) {
    return [...(deleted ? [STILL_THERE] : []), OFFLINE, LEAVES_LATER].join(" ");
  }
  const said = REASONS[reason].replace("{server}", () => server);
  return [
    ...(deleted ? [STILL_THERE] : []),
    said,
    ...(retries ? [KEEPS_TRYING] : []),
    ...(offline && retryable ? [OFFLINE] : []),
  ].join(" ");
}
