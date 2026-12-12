import type { InsightsStorageInput, InsightsStoredKind } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useRef, useState } from "react";

import {
  usePreviewStoragePolicy,
  useSetStoragePolicy,
} from "~/features/insights/api/insights.mutations";
import { useReadStorageAgain } from "~/features/insights/api/insights.queries";
import type { PrunableKind } from "~/features/insights/lib/stored-kinds";
import { notifySaveRefused } from "~/lib/notify";

export type Policy = InsightsStoredKind["policy"];

export type PolicyEdit =
  | { field: "keep"; value: boolean }
  | { field: "maxAgeDays"; value: number | null }
  | { field: "maxBytes"; value: number | null };

export type PolicyChange = {
  kind: PrunableKind;
  edit: PolicyEdit;
  opener: HTMLElement | null;
};

export type PolicyQuestion = {
  change: PolicyChange;
  policy: Policy;
  bytes: number;
  changedMeanwhile: boolean;
};

type Proposal = {
  change: PolicyChange;
  policy: Policy;
  changedMeanwhile: boolean;
};

type PolicyChanges = {
  changing: PolicyChange | null;
  question: PolicyQuestion | null;
  start: (change: PolicyChange, policy: Policy) => void;
  confirm: (question: PolicyQuestion) => void;
  cancel: () => void;
};

const MOST_TRIES = 3;

export function edited(policy: Policy, edit: PolicyEdit): Policy {
  return { ...policy, [edit.field]: edit.value };
}

export function usePolicyChange(input: InsightsStorageInput): PolicyChanges {
  const [changing, setChanging] = useState<PolicyChange | null>(null);
  const [question, setQuestion] = useState<PolicyQuestion | null>(null);
  const tries = useRef(0);
  const preview = usePreviewStoragePolicy();
  const set = useSetStoragePolicy();
  const readAgain = useReadStorageAgain(input);

  const limitsOf = ({ change, policy }: Proposal) => {
    const { keep, maxAgeDays, maxBytes } = edited(policy, change.edit);
    return {
      orgId: input.orgId,
      kind: change.kind,
      keep,
      maxAgeDays,
      maxBytes,
    };
  };

  const proposeAgain = async (proposal: Proposal): Promise<void> => {
    const { change, policy } = proposal;
    const { kinds } = await readAgain();
    const read = kinds.find(({ kind }) => kind === change.kind);
    tries.current += 1;
    if (read === undefined || tries.current > MOST_TRIES) {
      throw new Error("The setting keeps changing");
    }
    await propose({
      change,
      policy: read.policy,
      changedMeanwhile:
        proposal.changedMeanwhile || read.policy.revision !== policy.revision,
    });
  };

  const propose = async (proposal: Proposal): Promise<void> => {
    const { change, policy, changedMeanwhile } = proposal;
    const leaving = await preview.mutateAsync(limitsOf(proposal));
    if (leaving.revision !== policy.revision) {
      await proposeAgain(proposal);
      return;
    }
    if (leaving.count > 0) {
      const { bytes } = leaving;
      setQuestion({ change, policy, bytes, changedMeanwhile });
      return;
    }
    await apply(proposal, false);
  };

  const apply = async (
    proposal: Proposal,
    confirmed: boolean,
  ): Promise<void> => {
    const { revision } = proposal.policy;
    try {
      await set.mutateAsync({ ...limitsOf(proposal), confirmed, revision });
    } catch (error) {
      const code = exceptionCodeOf(error);
      if (
        code !== "STORAGE.POLICY_CHANGED" &&
        code !== "STORAGE.CONFIRMATION_NEEDED"
      ) {
        throw error;
      }
      await proposeAgain(proposal);
      return;
    }
    setChanging(null);
  };

  const run = async (step: () => Promise<void>): Promise<void> => {
    try {
      await step();
    } catch (error) {
      setChanging(null);
      notifySaveRefused(error);
    }
  };

  return {
    changing,
    question,
    start: (change, policy) => {
      if (changing !== null) {
        return;
      }
      tries.current = 0;
      setChanging(change);
      void run(() => propose({ change, policy, changedMeanwhile: false }));
    },
    confirm: (confirmed) => {
      setChanging(confirmed.change);
      void run(() => apply(confirmed, true));
    },
    cancel: () => {
      setQuestion(null);
      setChanging(null);
    },
  };
}
