import type { z } from "zod";

import type {
  insightsPrunableKindSchema,
  insightsStorageAlertSchema,
} from "./insights.contract.js";

export type StorageAlertWords = {
  title: string;
  deadline: string | null;
  consequence: string;
};

type FormatPercent = (ratio: number) => string;

type Alert = Pick<
  z.infer<typeof insightsStorageAlertSchema>,
  "subject" | "percent" | "fullInDays"
>;

const KIND_NAMES: Record<z.infer<typeof insightsPrunableKindSchema>, string> = {
  conversations: "Conversations",
  documents: "Documents",
  comments: "Comments",
  frictions: "Frictions",
  "skill-uses": "Skill and flow uses",
  load: "Load history",
};

const NAMES = new Map(Object.entries(KIND_NAMES));

const SINGULAR: ReadonlySet<string> = new Set(["load"]);

function inDays({ percent, fullInDays }: Alert): string | null {
  if (percent >= 100 || fullInDays === null) return null;
  return fullInDays === 1 ? "in 1 day" : `in ${fullInDays} days`;
}

function diskWords(
  alert: Alert,
  formatPercent: FormatPercent,
): StorageAlertWords {
  const when = inDays(alert);
  return {
    title: `The server's disk is ${formatPercent(alert.percent / 100)} full`,
    deadline: when === null ? null : `it fills up ${when}`,
    consequence:
      alert.percent >= 100
        ? "The server cannot save anything more until there is room."
        : "Once it is full, the server cannot save anything more.",
  };
}

export function storedKindName(kind: string): string | null {
  return NAMES.get(kind) ?? null;
}

export function isSingularKind(kind: string): boolean {
  return SINGULAR.has(kind) || !NAMES.has(kind);
}

export function storageAlertWords(
  alert: Alert,
  formatPercent: FormatPercent,
): StorageAlertWords {
  const { subject, percent } = alert;
  if (subject === "disk") return diskWords(alert, formatPercent);
  const one = isSingularKind(subject);
  const when = inDays(alert);
  const reaches = one ? "it reaches its limit" : "they reach it";
  const deleted = one ? "oldest data is deleted" : "oldest are deleted";
  return {
    title: `${storedKindName(subject) ?? "Storage"} ${one ? "is" : "are"} at ${formatPercent(percent / 100)} of ${one ? "its" : "their"} limit`,
    deadline: when === null ? null : `${reaches} ${when}`,
    consequence: `${percent >= 100 ? "The" : "Past it, the"} ${deleted} to make room.`,
  };
}
