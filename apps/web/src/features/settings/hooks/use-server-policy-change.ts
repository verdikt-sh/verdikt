import type { InsightsPolicyRules, InsightsStorageInput } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useEffect, useRef, useState } from "react";

import {
  usePreviewStoragePolicy,
  useSetStoragePolicy,
  useUndoStoragePolicy,
} from "~/features/settings/api/server-storage.mutations";
import {
  useReadStorageAgain,
  useStorageAsRead,
} from "~/features/settings/api/server-storage.queries";
import { notify, notifyFailure } from "~/lib/notify";
import type { PrunableKind } from "~/lib/stored-kinds";

type Policy = InsightsPolicyRules & { revision: number };

export type ServerPolicyEdit = Partial<InsightsPolicyRules>;

export type ServerPolicyChange = {
  kind: PrunableKind;
  edit: ServerPolicyEdit;
  opener: HTMLElement | null;
};

export type ServerPolicyQuestion = {
  change: ServerPolicyChange;
  bytes: number;
  heldBytes: number | null;
  effectiveAt: string | null;
  stopsKeeping: boolean;
  changedMeanwhile: boolean;
  answer: (agreed: boolean) => void;
};

type Try = { policy: Policy; count: number; changedMeanwhile: boolean };

const MOST_TRIES = 4;

const RETRIED: ReadonlySet<string | null> = new Set([
  "STORAGE.POLICY_CHANGED",
  "STORAGE.CONFIRMATION_NEEDED",
]);

export function useServerPolicyChange(input: InsightsStorageInput) {
  const [changing, setChanging] = useState<readonly ServerPolicyChange[]>([]);
  const [asked, setAsked] = useState<readonly ServerPolicyQuestion[]>([]);
  const lines = useRef(new Map<PrunableKind, Promise<void>>());
  const preview = usePreviewStoragePolicy();
  const set = useSetStoragePolicy(input);
  const undo = useUndoStoragePolicy(input);
  const readAgain = useReadStorageAgain(input);
  const asRead = useStorageAsRead(input);
  const isLeft = useRef(false);
  useEffect(() => {
    isLeft.current = false;
    return () => {
      isLeft.current = true;
    };
  }, []);

  const ask = (
    question: Omit<ServerPolicyQuestion, "answer">,
  ): Promise<boolean> => {
    if (isLeft.current) {
      throw new Error("The page that asks was left");
    }
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const entry: ServerPolicyQuestion = {
      ...question,
      answer: (agreed) => {
        setAsked((waiting) => waiting.filter((one) => one !== entry));
        resolve(agreed);
      },
    };
    setAsked((waiting) => [...waiting, entry]);
    return promise;
  };

  const isSettled = async (
    change: ServerPolicyChange,
    { policy, changedMeanwhile }: Try,
  ): Promise<boolean> => {
    const { revision, ...rules } = { ...policy, ...change.edit };
    const limits = { orgId: input.orgId, kind: change.kind, ...rules };
    const leaving = await preview.mutateAsync(limits);
    if (leaving.revision !== revision) {
      return false;
    }
    const confirmed = leaving.count > 0;
    if (
      confirmed &&
      !(await ask({
        change,
        bytes: leaving.bytes,
        heldBytes: leaving.heldBytes,
        effectiveAt: leaving.effectiveAt,
        stopsKeeping: !rules.keep,
        changedMeanwhile,
      }))
    ) {
      return true;
    }
    try {
      await set.mutateAsync({ ...limits, confirmed, revision });
      if (changedMeanwhile && !confirmed) {
        notify("STORAGE.APPLIED_OVER_ANOTHER");
      }
      return true;
    } catch (error) {
      if (RETRIED.has(exceptionCodeOf(error))) {
        return false;
      }
      throw error;
    }
  };

  const settle = async (
    change: ServerPolicyChange,
    turn: Try,
  ): Promise<void> => {
    if (await isSettled(change, turn)) {
      return;
    }
    const { kinds } = await readAgain();
    const read = kinds.find(({ kind }) => kind === change.kind)?.policy;
    if (read === undefined || turn.count >= MOST_TRIES) {
      throw new Error("The setting keeps changing");
    }
    await settle(change, {
      policy: read,
      count: turn.count + 1,
      changedMeanwhile:
        turn.changedMeanwhile || read.revision !== turn.policy.revision,
    });
  };

  const settleFromRead = async (change: ServerPolicyChange): Promise<void> => {
    const { kinds } = asRead() ?? (await readAgain());
    const policy = kinds.find(({ kind }) => kind === change.kind)?.policy;
    if (policy !== undefined) {
      await settle(change, { policy, count: 1, changedMeanwhile: false });
    }
  };

  const line = (kind: PrunableKind, write: () => Promise<unknown>): void => {
    const before = lines.current.get(kind) ?? Promise.resolve();
    lines.current.set(
      kind,
      before.then(write).then(
        () => undefined,
        (error: unknown) => {
          notifyFailure(error, "CHANGE.NOT_SAVED");
        },
      ),
    );
  };

  const run = async (change: ServerPolicyChange): Promise<void> => {
    await settleFromRead(change).catch((error: unknown) => {
      notifyFailure(error, "CHANGE.NOT_SAVED");
    });
    setChanging((waiting) => waiting.filter((one) => one !== change));
  };

  return {
    question: asked[0] ?? null,
    editOf: (kind: string): ServerPolicyEdit | null => {
      const edits = changing.filter((change) => change.kind === kind);
      return edits.length === 0
        ? null
        : edits.reduce<ServerPolicyEdit>(
            (merged, { edit }) => ({ ...merged, ...edit }),
            {},
          );
    },
    start: (change: ServerPolicyChange): void => {
      setChanging((waiting) => [...waiting, change]);
      line(change.kind, () => run(change));
    },
    undo: (kind: PrunableKind): void => {
      line(kind, () => undo.mutateAsync(kind));
    },
  };
}
