import type { ClaudeModel, FlowDetail } from "@repo/sdk";
import { Link, useParams } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { useFlow } from "~/api/flow.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { ChangeFlowCard } from "~/features/flows/components/change-flow";
import { FlowDefaults } from "~/features/flows/components/flow-defaults";
import { FlowHeading } from "~/features/flows/components/flow-heading";
import { FlowInputs } from "~/features/flows/components/flow-inputs";
import { FlowMenu } from "~/features/flows/components/flow-menu";
import { FlowProblem } from "~/features/flows/components/flow-problem";
import { LocalChangesCard } from "~/features/flows/components/local-changes";
import { StepCard } from "~/features/flows/components/step-card";
import { StepTransition } from "~/features/flows/components/step-transition";
import { MESSAGES } from "~/lib/messages";

type FlowStepsProps = {
  flow: FlowDetail;
  models: readonly ClaudeModel[] | undefined;
};

function FlowBreadcrumb({ name }: { name: string | null }) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <Link to="/flows" className="shrink-0 text-intro-muted hover:underline">
        Flows
      </Link>
      {name !== null && (
        <>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground/60"
          />
          <span className="truncate text-item-title">{name}</span>
        </>
      )}
    </nav>
  );
}

function FlowSteps({ flow, models }: FlowStepsProps) {
  return (
    <PageSection title="Steps">
      <ol aria-label="Steps" className="flex flex-col">
        {flow.steps.map((step, index) => (
          <Fragment key={`${String(index)}-${step.skill}`}>
            <li>
              <StepCard
                index={index}
                step={step}
                defaults={flow.defaults}
                models={models}
              />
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
      <ChangeFlowCard flow={flow} />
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
  return (
    <main
      aria-label="Flow"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <FlowBreadcrumb name={flow?.name ?? null} />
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
