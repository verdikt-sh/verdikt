import type {
  AutomationAgent,
  FilledInputs,
  FlowSummary,
  PrepareFlowInput,
  Repo,
  StartCheck,
} from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { useAgentModels } from "~/api/agent.queries";
import { usePrepareFlow, useTrustFlowScripts } from "~/api/flow.mutations";
import { usePreferences } from "~/api/preference.queries";
import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import { useLeft } from "~/features/automations/hooks/use-left";
import { startChoiceOf } from "~/lib/choices";
import { launchPromptOf } from "~/lib/launch-ask";
import { notifyFailure } from "~/lib/notify";
import { startRefOf } from "~/lib/start-ask";
import { trustedBy, trustedCountOf } from "~/lib/start-check";

type Asked = {
  check: StartCheck;
  start: PrepareFlowInput;
  proceed: () => void;
};

type AskedAbout = {
  flow: Pick<FlowSummary, "token">;
  repo: Repo;
  launchText: string | null;
  inputs: FilledInputs;
  agent: AutomationAgent | null;
};

function noSignIn(): void {
  return undefined;
}

export function useScriptQuestion(): {
  asking: boolean;
  approvedFirst: (about: AskedAbout, proceed: () => void) => void;
  dialog: ReactNode;
} {
  const prepare = usePrepareFlow();
  const trust = useTrustFlowScripts();
  const preferences = usePreferences().data;
  const models = useAgentModels().data;
  const [asked, setAsked] = useState<Asked | null>(null);
  const left = useLeft();

  const approvedFirst = (
    { flow, repo, launchText, inputs, agent }: AskedAbout,
    proceed: () => void,
  ): void => {
    const choice = agent ?? startChoiceOf(preferences, models);
    if (choice === null) {
      proceed();
      return;
    }
    const { model, effort, permissionMode, fastMode } = choice;
    const start: PrepareFlowInput = {
      repoId: repo.id,
      prompt: launchPromptOf(flow.token, launchText),
      inputs: launchText === null ? inputs : null,
      from: "base",
      model,
      effort,
      permissionMode,
      fastMode,
      stepsAgent: agent?.id ?? null,
      startRef: startRefOf(repo),
      taskId: null,
    };
    void prepare
      .mutateAsync(start)
      .catch(() => null)
      .then((check) => {
        if (left.current) {
          return;
        }
        if (check === null || trustedCountOf(trustedBy(check)) === 0) {
          proceed();
          return;
        }
        setAsked({
          start,
          proceed,
          check: {
            ...check,
            refused: null,
            missing: [],
            secrets: [],
            signIns: [],
            tools:
              check.tools === null ? null : { ...check.tools, secrets: [] },
          },
        });
      });
  };

  return {
    asking: prepare.isPending || trust.isPending,
    approvedFirst,
    dialog: asked !== null && (
      <FlowScriptsTrustDialog
        check={asked.check}
        about="automation"
        onTrust={() => {
          setAsked(null);
          trust.mutate(
            {
              ...asked.start,
              ...trustedBy(asked.check),
            },
            {
              onSuccess: asked.proceed,
              onError: (error) => {
                notifyFailure(error, "CHANGE.NOT_SAVED");
              },
            },
          );
        }}
        onCancel={() => {
          setAsked(null);
        }}
        onSignIn={noSignIn}
        signingIn={null}
      />
    ),
  };
}
