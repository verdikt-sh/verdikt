import type { InsightsStorageInput } from "@repo/sdk";
import { useRef, useState } from "react";

import {
  usePreviewStorageLimit,
  useSetStorageLimit,
} from "~/features/settings/api/server-storage.mutations";
import { notifyFailure } from "~/lib/notify";

type LimitChoice = { maxBytes: number | null; opener: HTMLElement | null };

export type LimitQuestion = LimitChoice & {
  bytes: number;
  effectiveAt: string | null;
};

export function useLimitChange(input: InsightsStorageInput) {
  const preview = usePreviewStorageLimit();
  const set = useSetStorageLimit(input);
  const [choice, setChoice] = useState<LimitChoice | null>(null);
  const [question, setQuestion] = useState<LimitQuestion | null>(null);
  const latest = useRef<LimitChoice | null>(null);

  const forget = (): void => {
    latest.current = null;
    setChoice(null);
    setQuestion(null);
  };

  const apply = (maxBytes: number | null): void => {
    const saved: LimitChoice = { maxBytes, opener: null };
    latest.current = saved;
    setChoice(saved);
    setQuestion(null);
    void set
      .mutateAsync({ maxBytes })
      .catch((error: unknown) => {
        notifyFailure(error, "CHANGE.NOT_SAVED");
      })
      .finally(() => {
        if (latest.current === saved) {
          forget();
        }
      });
  };

  const choose = async (next: LimitChoice): Promise<void> => {
    latest.current = next;
    setChoice(next);
    setQuestion(null);
    try {
      const { bytes, effectiveAt } = await preview.mutateAsync({
        orgId: input.orgId,
        maxBytes: next.maxBytes,
      });
      if (latest.current !== next) {
        return;
      }
      if (bytes === 0 && effectiveAt === null) {
        apply(next.maxBytes);
        return;
      }
      setQuestion({ ...next, bytes, effectiveAt });
    } catch (error) {
      if (latest.current === next) {
        forget();
        notifyFailure(error, "CHANGE.NOT_SAVED");
      }
    }
  };

  return { choice, question, choose, apply, forget };
}
