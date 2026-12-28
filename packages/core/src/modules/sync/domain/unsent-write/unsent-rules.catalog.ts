import type {
  SyncedName,
  UnsentReason,
  UnsentRule,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";

export interface RefusedWrite {
  name: SyncedName;
  reason: UnsentReason;
  deletes: boolean;
}

const NEVER_IGNORED = { deletions: false, names: [] } as const;

const FAILED: UnsentRule = {
  retry: "soon",
  shown: "after-tries",
  mayBeReceived: false,
  waitsForParent: false,
  ignored: NEVER_IGNORED,
};

const REFUSED: UnsentRule = { ...FAILED, retry: "on-change", shown: "at-once" };

export const UNSENT_RULES: Record<UnsentReason, UnsentRule> = {
  "server-error": { ...FAILED, mayBeReceived: true },
  timeout: { ...FAILED, mayBeReceived: true },
  rejected: FAILED,
  unreadable: { ...FAILED, retry: "slowly" },
  "content-missing": { ...FAILED, retry: "slowly" },
  "parent-missing": {
    ...FAILED,
    retry: "slowly",
    waitsForParent: true,
    ignored: { deletions: true, names: ["commentThread.resolve"] },
  },
  "not-owner": {
    ...REFUSED,
    ignored: { deletions: false, names: ["commentThread.resolve"] },
  },
  "not-understood": REFUSED,
  invalid: REFUSED,
  "too-large": REFUSED,
  overtaken: {
    ...REFUSED,
    retry: "never",
    ignored: { deletions: false, names: ["taskActivity.save"] },
  },
};

export function isIgnored({ name, reason, deletes }: RefusedWrite): boolean {
  const { deletions, names } = UNSENT_RULES[reason].ignored;
  return (deletes && deletions) || names.includes(name);
}
