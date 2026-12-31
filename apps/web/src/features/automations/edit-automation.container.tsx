import type { AutomationDetail } from "@repo/sdk";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";

import { useUpdateAutomation } from "~/api/automation.mutations";
import { useAutomation } from "~/api/automation.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { AutomationsBreadcrumb } from "~/components/automations-breadcrumb";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { AutomationForm } from "~/features/automations/components/automation-form";
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { useAutomationForm } from "~/features/automations/hooks/use-automation-form";
import type { AutomationFields } from "~/features/automations/hooks/use-form-save";
import { useLeft } from "~/features/automations/hooks/use-left";
import { useTurn } from "~/features/automations/hooks/use-turn";
import {
  NEW_TRIGGER,
  triggerDraftOf,
} from "~/features/automations/lib/trigger-draft";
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
import {
  DEFAULT_AT,
  DEFAULT_CRON,
  isUnknownStart,
  pickOf,
} from "~/lib/schedule";

function startOf({
  automation,
  inputs,
  launchText,
  agent,
}: AutomationDetail): AutomationDraft {
  const { name, flow, repo, starts } = automation;
  const isScheduled = starts.kind === "schedule";
  const cron =
    isScheduled && !isUnknownStart(starts) ? starts.cron : DEFAULT_CRON;
  return {
    name,
    flowId: flow.id,
    repoId: repo.id,
    values:
      flow.id === null
        ? {}
        : { [flow.id]: { ...inputs, [LAUNCH_TEXT]: launchText ?? "" } },
    agent,
    startsBy: isScheduled ? "schedule" : "tool",
    trigger: isScheduled
      ? NEW_TRIGGER
      : triggerDraftOf(starts, {
          flowId: flow.id,
          repoId: repo.id,
          agent,
          launchText: LAUNCH_TEXT,
        }),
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
  const { fill, turnOn = false } = useSearch({
    from: "/_app/automations/$automationId_/edit",
  });
  const token = flowTokenOf(flow);
  const form = useAutomationForm(id, {
    start: startOf(detail),
    edited: {
      token,
      secrets: secretInputs.flatMap(({ name, kept }) => (kept ? [name] : [])),
      lost: turnOn ? automation.missingSecrets : [],
    },
  });
  const { keep, clear } = useDraftActions();
  const update = useUpdateAutomation();
  const turn = useTurn();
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
        if (turnOn) {
          turn({ id, name: fields.name }, true);
        }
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
      submitLabel={turnOn ? "Save and turn on" : "Save"}
      form={form}
      fill={fill ?? null}
      unknownStart={isUnknownStart(automation.starts)}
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
  const search = useSearch({ from: "/_app/automations/$automationId_/edit" });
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
      search,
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
