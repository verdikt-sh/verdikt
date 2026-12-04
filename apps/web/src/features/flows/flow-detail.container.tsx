import type { ClaudeModel, FlowDetail, FlowEdit } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { useEditFlow } from "~/api/flow.mutations";
import { useFlow } from "~/api/flow.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { AddStepMenu } from "~/features/flows/components/add-step-menu";
import { FlowDefaults } from "~/features/flows/components/flow-defaults";
import {
  FlowHeading,
  ReadOnlyFlowHeading,
} from "~/features/flows/components/flow-heading";
import { StepCard } from "~/features/flows/components/step-card";
import { TransitionPicker } from "~/features/flows/components/transition-picker";
import { MESSAGES } from "~/lib/messages";
import { notify } from "~/lib/notify";

type FlowStepsProps = {
  flow: FlowDetail;
  models: readonly ClaudeModel[] | undefined;
  onEdit: ((edit: FlowEdit) => void) | null;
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

function FlowSteps({ flow, models, onEdit }: FlowStepsProps) {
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
                onEdit={onEdit}
              />
            </li>
            {index < flow.steps.length - 1 && (
              <li aria-label={`After step ${String(index + 1)}`}>
                <TransitionPicker
                  transition={step.transition}
                  onChoose={
                    onEdit === null
                      ? null
                      : (transition) => {
                          onEdit({ kind: "setTransition", index, transition });
                        }
                  }
                />
              </li>
            )}
          </Fragment>
        ))}
      </ol>
      {onEdit !== null && (
        <div className="mt-1">
          <AddStepMenu
            skills={flow.allowedSkills}
            onAdd={(skill) => {
              onEdit({ kind: "addStep", skill });
            }}
          />
        </div>
      )}
    </PageSection>
  );
}

function FlowEditor({ flow }: { flow: FlowDetail }) {
  const navigate = useNavigate();
  const edit = useEditFlow(flow.id);
  const models = useClaudeModels().data?.models;
  const onEdit = (change: FlowEdit) => {
    edit.mutate(change, {
      onSuccess: (edited) => {
        if (edited.id !== flow.id) {
          void navigate({
            to: "/flows/$flowId",
            params: { flowId: edited.id },
            replace: true,
          });
        }
      },
      onError: (error) => {
        notify(
          exceptionCodeOf(error) === "FLOW.NAME_TAKEN"
            ? "FLOW.NAME_TAKEN"
            : "FLOW.NOT_SAVED",
        );
      },
    });
  };
  return (
    <div className="mx-auto flex w-full max-w-156 flex-col gap-6 px-6 pt-10 pb-16">
      <FlowHeading
        flow={flow}
        onRename={(name) => {
          onEdit({ kind: "rename", name });
        }}
        onDescribe={(description) => {
          onEdit({ kind: "describe", description });
        }}
      />
      <FlowDefaults defaults={flow.defaults} models={models} onEdit={onEdit} />
      <FlowSteps flow={flow} models={models} onEdit={onEdit} />
    </div>
  );
}

function FlowReader({ flow }: { flow: FlowDetail }) {
  const models = useClaudeModels().data?.models;
  return (
    <div className="mx-auto flex w-full max-w-156 flex-col gap-6 px-6 pt-10 pb-16">
      <ReadOnlyFlowHeading flow={flow} />
      <FlowDefaults defaults={flow.defaults} models={models} onEdit={null} />
      <FlowSteps flow={flow} models={models} onEdit={null} />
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
      {flow !== null ? (
        flow.editable ? (
          <FlowEditor key={flow.id} flow={flow} />
        ) : (
          <FlowReader key={flow.id} flow={flow} />
        )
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
