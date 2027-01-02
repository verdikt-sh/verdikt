import { useNavigate, useSearch } from "@tanstack/react-router";

import { useCreateAutomation } from "~/api/automation.mutations";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { AutomationsBreadcrumb } from "~/components/automations-breadcrumb";
import { AutomationForm } from "~/features/automations/components/automation-form";
import { useAutomationForm } from "~/features/automations/hooks/use-automation-form";
import type { AutomationFields } from "~/features/automations/hooks/use-form-save";
import { NEW_TRIGGER } from "~/features/automations/lib/trigger-draft";
import {
  type AutomationDraft,
  useDraftActions,
} from "~/features/automations/stores/automation-drafts";
import { useClose } from "~/hooks/use-close";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { AutomationRefusedError, creationOf } from "~/lib/automation-cache";
import { notifyWithAction } from "~/lib/notify";
import { DEFAULT_AT, DEFAULT_CRON } from "~/lib/schedule";

const TITLE = "New automation";

function startOf(flowId: string | null): AutomationDraft {
  return {
    name: null,
    flowId,
    repoId: null,
    values: {},
    agent: null,
    startsBy: "schedule",
    trigger: NEW_TRIGGER,
    cron: DEFAULT_CRON,
    at: DEFAULT_AT,
    custom: false,
  };
}

export function NewAutomationContainer() {
  const { flow: flowId } = useSearch({ from: "/_app/automations/new" });
  const key = `new:${flowId ?? ""}`;
  const form = useAutomationForm(key, {
    start: startOf(flowId ?? null),
    edited: null,
  });
  const { keep, clear } = useDraftActions();
  const orgId = useShownSpace().current;
  const create = useCreateAutomation();
  const navigate = useNavigate();
  const leave = (): void => {
    void navigate({ to: "/automations" });
  };
  useClose(leave);

  const save = (fields: AutomationFields, repoName: string): void => {
    const { draft } = form;
    create.mutateAsync(creationOf({ ...fields, orgId }, repoName)).then(
      () => {
        clear(key);
      },
      (error: unknown) => {
        keep(key, {
          draft,
          errors: error instanceof AutomationRefusedError ? error.errors : null,
        });
        notifyWithAction("AUTOMATION.NOT_CREATED", {
          values: { name: fields.name },
          onAction: () => {
            void navigate({
              to: "/automations/new",
              search: flowId === undefined ? {} : { flow: flowId },
            });
          },
        });
      },
    );
    leave();
  };

  return (
    <main
      aria-label={TITLE}
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      <HeaderPortal slot="title">
        <AutomationsBreadcrumb here={TITLE} />
      </HeaderPortal>
      <AutomationForm
        title={TITLE}
        submitLabel="Create"
        form={form}
        fill={null}
        goneFlow={null}
        saving={create.isPending}
        onSave={(fields, repo) => {
          save(fields, repo.name);
        }}
        onCancel={() => {
          clear(key);
          leave();
        }}
      />
    </main>
  );
}
