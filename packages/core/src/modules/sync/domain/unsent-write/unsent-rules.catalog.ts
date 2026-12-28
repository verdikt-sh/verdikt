import type {
  SyncedName,
  UnsentReason,
  UnsentRule,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";

export interface RefusedWriteInput {
  name: SyncedName;
  reason: UnsentReason;
  deletes: boolean;
  parentHere?: boolean;
}

const NEVER_IGNORED = {
  deletions: false,
  names: [],
  evenIfParentHere: true,
} as const;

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
    ignored: {
      deletions: true,
      names: ["commentThread.resolve"],
      evenIfParentHere: false,
    },
  },
  "not-owner": {
    ...REFUSED,
    ignored: {
      deletions: false,
      names: ["commentThread.resolve"],
      evenIfParentHere: true,
    },
  },
  "not-understood": REFUSED,
  invalid: REFUSED,
  "too-large": REFUSED,
  overtaken: {
    ...REFUSED,
    retry: "never",
    ignored: {
      deletions: false,
      names: ["taskActivity.save"],
      evenIfParentHere: true,
    },
  },
};

export function isIgnored({
  name,
  reason,
  deletes,
  parentHere = false,
}: RefusedWriteInput): boolean {
  const { deletions, names, evenIfParentHere } = UNSENT_RULES[reason].ignored;
  return (
    (deletes && deletions) ||
    (names.includes(name) && (evenIfParentHere || !parentHere))
  );
}
