import type { AutomationDetail } from "@repo/sdk";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";

import { useUpdateAutomation } from "~/api/automation.mutations";
import { useAutomation } from "~/api/automation.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import {
  type AutomationFields,
  AutomationForm,
} from "~/features/automations/components/automation-form";
import { AutomationsBreadcrumb } from "~/features/automations/components/automations-breadcrumb";
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { useAutomationForm } from "~/features/automations/hooks/use-automation-form";
import { useLeft } from "~/features/automations/hooks/use-left";
import {
  type AutomationDraft,
  LAUNCH_TEXT,
  useDraftActions,
} from "~/features/automations/stores/automation-drafts";
import { useClose } from "~/hooks/use-close";
import { AutomationRefusedError } from "~/lib/automation-cache";
import { flowTokenOf } from "~/lib/automation-state";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure, notifyWithAction } from "~/lib/notify";
import { DEFAULT_AT, pickOf } from "~/lib/schedule";

function startOf({
  automation,
  inputs,
  launchText,
}: AutomationDetail): AutomationDraft {
  const { name, flow, repo, cron } = automation;
  return {
    name,
    flowId: flow.id,
    repoId: repo.id,
    values:
      flow.id === null
        ? {}
        : { [flow.id]: { ...inputs, [LAUNCH_TEXT]: launchText ?? "" } },
    cron,
    at: pickOf(cron, DEFAULT_AT).at,
    custom: false,
  };
}

function EditForm({
  detail,
  onLeave,
  onReopen,
}: {
  detail: AutomationDetail;
  onLeave: () => void;
  onReopen: () => void;
}) {
  const { automation, secretInputs } = detail;
  const { id, flow } = automation;
  const { fill } = useSearch({ from: "/_app/automations/$automationId_/edit" });
  const token = flowTokenOf(flow);
  const form = useAutomationForm(id, {
    start: startOf(detail),
    edited: {
      token,
      secrets: secretInputs.flatMap(({ name, kept }) => (kept ? [name] : [])),
    },
  });
  const { keep, clear } = useDraftActions();
  const update = useUpdateAutomation();
  const left = useLeft();

  const save = (fields: AutomationFields): void => {
    const { draft } = form;
    const failure = {
      code: "AUTOMATION.NOT_SAVED",
      values: { name: fields.name },
    } as const;
    update.mutateAsync({ id, ...fields }).then(
      () => {
        clear(id);
        if (!left.current) {
          onLeave();
        }
      },
      (error: unknown) => {
        const errors =
          error instanceof AutomationRefusedError ? error.errors : null;
        keep(id, { draft, errors });
        if (left.current) {
          notifyWithAction(failure.code, {
            values: failure.values,
            onAction: onReopen,
          });
        } else if (errors === null) {
          notifyFailure(error, failure);
        }
      },
    );
  };

  return (
    <AutomationForm
      title="Edit automation"
      submitLabel="Save"
      form={form}
      fill={fill ?? null}
      goneFlow={form.draft.flowId === flow.id ? token : null}
      saving={update.isPending}
      onSave={save}
      onCancel={() => {
        clear(id);
        onLeave();
      }}
    />
  );
}

export function EditAutomationContainer() {
  const automationId = useParams({
    from: "/_app/automations/$automationId_/edit",
    select: (params) => params.automationId,
  });
  const { detail, loading, failed, reread } = useAutomation(automationId);
  const navigate = useNavigate();
  const leave = (): void => {
    void navigate({
      to: "/automations/$automationId",
      params: { automationId },
    });
  };
  const reopen = (): void => {
    void navigate({
      to: "/automations/$automationId/edit",
      params: { automationId },
    });
  };
  useClose(leave);
  return (
    <main
      aria-label="Edit automation"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      <HeaderPortal slot="title">
        <AutomationsBreadcrumb here="Edit" />
      </HeaderPortal>
      {detail !== null ? (
        <EditForm
          key={automationId}
          detail={detail}
          onLeave={leave}
          onReopen={reopen}
        />
      ) : loading ? (
        <LoadingIndicator />
      ) : failed ? (
        <NotLoaded code="AUTOMATION.NOT_LOADED" onRetry={reread} />
      ) : (
        <div className="px-4 py-3">
          <ErrorLine
            id="automation-gone"
            text={MESSAGES["AUTOMATION.GONE"].text}
          />
        </div>
      )}
    </main>
  );
}
