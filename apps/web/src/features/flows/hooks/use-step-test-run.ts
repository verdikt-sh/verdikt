import type { StepTest, StepTestPrepared, StepTestTarget } from "@repo/sdk";
import { useState } from "react";

import { useTrustStepTest } from "~/api/flow.mutations";
import { useTestStep } from "~/api/step-test.mutations";
import { useStepTest, useStepTestPrepared } from "~/api/step-test.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { notifyFailure } from "~/lib/notify";
import { startsWithQuestion } from "~/lib/start-check";

type StepTestRun = {
  test: StepTest | null;
  prepared: StepTestPrepared | null;
  notPrepared: boolean;
  needsYou: boolean;
  starting: boolean;
  asked: StepTestPrepared["check"] | null;
  run: (inputs: Record<string, string>) => void;
  trust: () => void;
  cancel: () => void;
};

type Asked = {
  check: StepTestPrepared["check"];
  inputs: Record<string, string>;
};

function notStarted(error: unknown): void {
  notifyFailure(error, "STEP_TEST.NOT_STARTED");
}

function refusedTrust(test: StepTest | null): boolean {
  const kind = test?.failure?.kind;
  return kind === "untrusted" || kind === "changed";
}

export function useStepTestRun(target: StepTestTarget): StepTestRun {
  const { test } = useStepTest(target);
  const read = useStepTestPrepared(target);
  const testStep = useTestStep();
  const { current: orgId } = useShownSpace();
  const trustStep = useTrustStepTest();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [working, setWorking] = useState(false);
  const [reviewed, setReviewed] = useState(false);

  const alone = (work: () => Promise<void>): void => {
    if (working) {
      return;
    }
    setWorking(true);
    work()
      .catch(notStarted)
      .finally(() => {
        setWorking(false);
      });
  };

  const go = async (inputs: Record<string, string>): Promise<void> => {
    await testStep.mutateAsync({ ...target, orgId, inputs });
  };

  return {
    test,
    prepared: read.data ?? null,
    notPrepared: !read.isPending && (read.data ?? null) === null,
    needsYou:
      test?.status !== "running" &&
      (refusedTrust(test) ||
        (reviewed && (read.data?.check.questions.length ?? 0) > 0)),
    starting: working,
    asked: asked?.check ?? null,
    run: (inputs) => {
      alone(async () => {
        const { data, error } = await read.refetch();
        if (error !== null && data !== undefined) {
          throw error;
        }
        if (error !== null) {
          return;
        }
        const check = data?.check ?? null;
        if (check !== null && startsWithQuestion(check)) {
          setReviewed(true);
          setAsked({ check, inputs });
          return;
        }
        await go(inputs);
      });
    },
    trust: () => {
      if (asked === null) {
        return;
      }
      setAsked(null);
      alone(async () => {
        const { questions } = asked.check;
        if (questions.length > 0) {
          await trustStep.mutateAsync({ ...target, questions });
        }
        await go(asked.inputs);
      });
    },
    cancel: () => {
      setAsked(null);
    },
  };
}
