import type { ClaudeModel, FlowDetail } from "@repo/sdk";
import { useNavigate, useParams } from "@tanstack/react-router";
import { Fragment, useState } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { useFlow } from "~/api/flow.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { FlowDefaults } from "~/features/flows/components/flow-defaults";
import { FlowHeading } from "~/features/flows/components/flow-heading";
import { FlowInputs } from "~/features/flows/components/flow-inputs";
import { FlowMenu } from "~/features/flows/components/flow-menu";
import { FlowProblem } from "~/features/flows/components/flow-problem";
import { FlowsBreadcrumb } from "~/features/flows/components/flows-breadcrumb";
import { LocalChangesCard } from "~/features/flows/components/local-changes";
import { StepCard } from "~/features/flows/components/step-card";
import { StepTestPanel } from "~/features/flows/components/step-test";
import { StepTransition } from "~/features/flows/components/step-transition";
import { useClose } from "~/hooks/use-close";
import { MESSAGES } from "~/lib/messages";

type FlowStepsProps = {
  flow: FlowDetail;
  models: readonly ClaudeModel[] | undefined;
};

function FlowSteps({ flow, models }: FlowStepsProps) {
  const [testing, setTesting] = useState<string | null>(null);
  const close = (): void => {
    setTesting(null);
  };
  return (
    <PageSection title="Steps">
      <ol aria-label="Steps" className="flex flex-col">
        {flow.steps.map((step, index) => (
          <Fragment key={`${String(index)}-${step.skill}`}>
            <li>
              <StepCard
                test={{
                  open: testing === step.id,
                  onToggle: () => {
                    setTesting((open) => (open === step.id ? null : step.id));
                  },
                }}
                index={index}
                step={step}
                defaults={flow.defaults}
                models={models}
              />
              {step.kind === "script" && testing === step.id && (
                <StepTestPanel
                  flowId={flow.id}
                  stepId={step.id}
                  onClose={close}
                  className="mt-2"
                />
              )}
            </li>
            {index < flow.steps.length - 1 && (
              <li aria-label={`After step ${String(index + 1)}`}>
                <StepTransition transition={step.transition} />
              </li>
            )}
          </Fragment>
        ))}
      </ol>
    </PageSection>
  );
}

function FlowReader({ flow }: { flow: FlowDetail }) {
  const models = useClaudeModels().data?.models;
  return (
    <div className="mx-auto flex w-full max-w-156 flex-col gap-6 px-6 pt-10 pb-16">
      <FlowHeading flow={flow} />
      <LocalChangesCard flow={flow} />
      {flow.problemDetail === null ? (
        <>
          {flow.inputs.length > 0 && <FlowInputs inputs={flow.inputs} />}
          <FlowDefaults defaults={flow.defaults} models={models} />
          <FlowSteps flow={flow} models={models} />
        </>
      ) : (
        <FlowProblem problem={flow.problemDetail} />
      )}
    </div>
  );
}

export function FlowDetailContainer() {
  const flowId = useParams({
    from: "/_app/flows/$flowId",
    select: (params) => params.flowId,
  });
  const { flow, loading, failed } = useFlow(flowId);
  const navigate = useNavigate();
  useClose(() => {
    void navigate({ to: "/flows" });
  });
  return (
    <main
      aria-label="Flow"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <FlowsBreadcrumb name={flow?.name ?? null} />
      </HeaderPortal>
      {flow !== null && (
        <HeaderPortal slot="actions">
          <FlowMenu flow={flow} />
        </HeaderPortal>
      )}
      {flow !== null ? (
        <FlowReader key={flow.id} flow={flow} />
      ) : loading ? (
        <LoadingIndicator />
      ) : (
        <div className="px-4 py-3">
          <ErrorLine
            id="flow-error"
            text={MESSAGES[failed ? "FLOWS.NOT_LOADED" : "FLOW.NOT_FOUND"].text}
          />
        </div>
      )}
    </main>
  );
}
