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
  "subject" | "percent" | "fullInDays" | "whenFull"
>;

const KIND_NAMES: Record<z.infer<typeof insightsPrunableKindSchema>, string> = {
  conversations: "Conversations",
  documents: "Documents",
  comments: "Comments",
  frictions: "Frictions",
  "skill-uses": "Skill and flow uses",
  load: "Load history",
  "replaced-documents": "Deleted and replaced documents",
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

function totalWords(
  alert: Alert,
  formatPercent: FormatPercent,
): StorageAlertWords {
  const when = inDays(alert);
  return {
    title: `The organization is at ${formatPercent(alert.percent / 100)} of its storage limit`,
    deadline: when === null ? null : `it reaches its limit ${when}`,
    consequence:
      alert.whenFull === "stop"
        ? "Nothing more is sent until there is room: deleting the oldest would not be enough."
        : `${alert.percent >= 100 ? "The" : "Past it, the"} oldest data is deleted to make room.`,
  };
}

function stoppingWords({ percent }: Alert): string {
  return percent >= 100
    ? "Nothing more is sent until there is room."
    : "Past it, nothing more is sent until there is room.";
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
  if (subject === "total") return totalWords(alert, formatPercent);
  const one = isSingularKind(subject);
  const when = inDays(alert);
  const reaches = one ? "it reaches its limit" : "they reach it";
  const deleted = one ? "oldest data is deleted" : "oldest are deleted";
  return {
    title: `${storedKindName(subject) ?? "Storage"} ${one ? "is" : "are"} at ${formatPercent(percent / 100)} of ${one ? "its" : "their"} limit`,
    deadline: when === null ? null : `${reaches} ${when}`,
    consequence:
      alert.whenFull === "stop"
        ? stoppingWords(alert)
        : `${percent >= 100 ? "The" : "Past it, the"} ${deleted} to make room.`,
  };
}
