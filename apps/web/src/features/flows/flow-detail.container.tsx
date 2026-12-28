import type { AgentModel, FlowDetail } from "@repo/sdk";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { Fragment, type ReactNode, useState } from "react";

import { useAgent, useAgentModels } from "~/api/agent.queries";
import { useFlow } from "~/api/flow.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { FixWithAgent } from "~/features/flows/components/fix-with-agent";
import { FlowDefaults } from "~/features/flows/components/flow-defaults";
import { FlowHeading } from "~/features/flows/components/flow-heading";
import { FlowInputs } from "~/features/flows/components/flow-inputs";
import { FlowLabels } from "~/features/flows/components/flow-labels";
import { FlowMenu } from "~/features/flows/components/flow-menu";
import { FlowNotReady } from "~/features/flows/components/flow-not-ready";
import { FlowProblem } from "~/features/flows/components/flow-problem";
import { FlowsBreadcrumb } from "~/features/flows/components/flows-breadcrumb";
import { LocalChangesCard } from "~/features/flows/components/local-changes";
import { StepCard } from "~/features/flows/components/step-card";
import { StepTestPanel } from "~/features/flows/components/step-test";
import { StepTransition } from "~/features/flows/components/step-transition";
import { useClose } from "~/hooks/use-close";
import { workingStepCountOf } from "~/lib/flow-change";
import { flowStartOf } from "~/lib/flow-search";
import { MESSAGES } from "~/lib/messages";

type FlowStepsProps = {
  flow: FlowDetail;
  models: readonly AgentModel[] | undefined;
  readOnly: boolean;
};

function FlowSteps({ flow, models, readOnly }: FlowStepsProps) {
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
                flowId={flow.id}
                test={
                  readOnly
                    ? null
                    : {
                        open: testing === step.id,
                        onToggle: () => {
                          setTesting((open) =>
                            open === step.id ? null : step.id,
                          );
                        },
                      }
                }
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

function FlowReader({
  flow,
  readOnly,
  automations,
}: {
  flow: FlowDetail;
  readOnly: boolean;
  automations: ReactNode;
}) {
  const agent = useAgent();
  const models = useAgentModels().data?.models;
  const localProblem = flow.localChanges?.problemDetail ?? null;
  const problem = localProblem ?? flow.problemDetail;
  const problemStepCount =
    localProblem === null ? flow.stepCount : workingStepCountOf(flow);
  const fixedLocally =
    flow.localChanges !== null &&
    localProblem === null &&
    flow.localChanges.stepCount > 0;
  const stepsShown = flow.problemDetail === null || flow.stepCount > 0;
  return (
    <div className="mx-auto flex w-full max-w-180 flex-col gap-6 px-6 pt-10 pb-16">
      <FlowHeading flow={flow} readOnly={readOnly} />
      {problem !== null && (
        <FlowProblem
          problem={problem}
          stepsShown={problemStepCount > 0}
          fixedLocally={fixedLocally}
          fix={
            readOnly || fixedLocally ? null : <FixWithAgent flowId={flow.id} />
          }
        />
      )}
      {flow.notReadyIn.length > 0 && <FlowNotReady repos={flow.notReadyIn} />}
      <LocalChangesCard flow={flow} readOnly={readOnly} />
      {!readOnly && automations}
      {stepsShown && (
        <>
          {flow.inputs.length > 0 && <FlowInputs inputs={flow.inputs} />}
          {flow.labels.length > 0 && <FlowLabels flow={flow} />}
          <FlowDefaults
            agent={agent}
            defaults={flow.defaults}
            models={models}
          />
          <FlowSteps flow={flow} models={models} readOnly={readOnly} />
        </>
      )}
    </div>
  );
}

export function FlowDetailContainer({
  automations = null,
}: {
  automations?: ReactNode;
}) {
  const flowId = useParams({
    from: "/_app/flows/$flowId",
    select: (params) => params.flowId,
  });
  const search = useSearch({ from: "/_app/flows/$flowId" });
  const { flow, loading, failed } = useFlow(flowId, {
    start: flowStartOf(search),
  });
  const readOnly = search.startRef !== undefined && flow?.level === "project";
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
        <FlowsBreadcrumb here={flow?.name ?? null} />
      </HeaderPortal>
      {flow !== null && !readOnly && (
        <HeaderPortal slot="actions">
          <FlowMenu flow={flow} />
        </HeaderPortal>
      )}
      {flow !== null ? (
        <FlowReader
          key={flow.id}
          flow={flow}
          readOnly={readOnly}
          automations={automations}
        />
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
