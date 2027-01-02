import type { Repo } from "@repo/sdk";
import { automationRunTitle } from "@repo/sdk/automation-title";
import { MessageSquare } from "lucide-react";
import { useEffect, useEffectEvent, useId } from "react";

import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { AgentField } from "~/features/automations/components/agent-field";
import {
  FlowChoice,
  RepositoryChoice,
} from "~/features/automations/components/flow-choice";
import { InputFields } from "~/features/automations/components/input-fields";
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { ScheduleFields } from "~/features/automations/components/schedule-fields";
import { StartsField } from "~/features/automations/components/starts-field";
import { TriggerFields } from "~/features/automations/components/trigger-fields";
import type { AutomationForm as Form } from "~/features/automations/hooks/use-automation-form";
import {
  type AutomationFields,
  useFormSave,
} from "~/features/automations/hooks/use-form-save";
import { focusField } from "~/features/automations/lib/focus-field";
import { type FormIds, idsOf } from "~/features/automations/lib/form-ids";
import type { FormProblems } from "~/features/automations/lib/form-problems";
import { FIRST_MODE } from "~/features/automations/lib/trigger-draft";
import { NO_TRIGGER_PROBLEMS } from "~/features/automations/lib/trigger-problems";

type AutomationFormProps = {
  title: string;
  submitLabel: string;
  form: Form;
  fill: string | null;
  goneFlow: string | null;
  unknownStart?: boolean;
  saving: boolean;
  onSave: (fields: AutomationFields, repo: Repo) => void;
  onCancel: () => void;
};

const NO_PROBLEMS: FormProblems = {
  name: null,
  flow: null,
  repo: null,
  inputs: {},
  secrets: null,
  trigger: NO_TRIGGER_PROBLEMS,
};

function onlyOf(
  problems: FormProblems["inputs"],
  input: string | null,
): FormProblems["inputs"] {
  const problem = input === null ? undefined : problems[input];
  return input === null || problem === undefined ? {} : { [input]: problem };
}

function shownBeforeTrying(
  { draft, trigger, problems }: Form,
  fill: string | null,
): FormProblems {
  return {
    ...NO_PROBLEMS,
    flow: draft.flowId === null ? null : problems.flow,
    inputs: onlyOf(problems.inputs, fill),
    trigger: {
      ...NO_TRIGGER_PROBLEMS,
      tool: (trigger?.ref ?? null) === null ? null : problems.trigger.tool,
    },
  };
}

function whereItRuns({ repo, branch }: Form): string | null {
  if (repo === null) {
    return null;
  }
  return branch === null
    ? `Runs in ${repo.name}.`
    : `Runs in ${repo.name}, from ${branch}.`;
}

function namesRuns({
  name,
  preview,
  trigger,
  inOrganisation,
}: Form): string | null {
  if (trigger !== null) {
    const named =
      "Each run is a task named after the title of what the tool finds.";
    return inOrganisation
      ? `${named} Your organization sees it, like the name of any task.`
      : named;
  }
  const [next] = preview?.next ?? [];
  return next === undefined
    ? null
    : `Each run is a task named ${automationRunTitle(name.trim() === "" ? "…" : name, new Date(next))}`;
}

function NameField({
  id,
  form,
  error,
}: {
  id: string;
  form: Form;
  error: string | null;
}) {
  return (
    <Field data-invalid={error === null ? undefined : true}>
      <FieldLabel htmlFor={id}>Name</FieldLabel>
      <Input
        id={id}
        value={form.name}
        autoComplete="off"
        maxLength={1000}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={`${id}-about`}
        onChange={(event) => {
          form.change({ name: event.target.value });
        }}
      />
      {error === null ? (
        <FieldDescription id={`${id}-about`} scale="note">
          {namesRuns(form)}
        </FieldDescription>
      ) : (
        <FieldError id={`${id}-about`}>{error}</FieldError>
      )}
    </Field>
  );
}

function StartFields({
  ids,
  form,
  problems,
  onRead,
}: {
  ids: FormIds;
  form: Form;
  problems: FormProblems;
  onRead: () => void;
}) {
  const { draft, trigger, preview, repos, change } = form;
  return trigger === null ? (
    <ScheduleFields
      cronId={ids.cron}
      schedule={draft}
      problem={preview?.problem ?? null}
      next={preview?.next ?? []}
      onChange={change}
    />
  ) : (
    <TriggerFields
      ids={ids}
      form={trigger}
      repoNameOf={(repoId) =>
        repos.find(({ id }) => id === repoId)?.name ?? null
      }
      problems={problems.trigger}
      onRead={onRead}
    />
  );
}

function RunNotes({
  byTool,
  asksAt,
}: {
  byTool: boolean;
  asksAt: number | null;
}) {
  return (
    <>
      {byTool && (
        <p className="text-note-muted">
          One run at a time, 20 an hour at most. What waits for its turn is
          kept.
        </p>
      )}
      {asksAt !== null && (
        <p className="flex items-center gap-2 text-note-muted">
          <MessageSquare
            aria-hidden="true"
            className="size-3.5 shrink-0 text-warning"
          />
          <span>
            This flow asks you a question at step {asksAt}. Each run will wait
            for you there.
          </span>
        </p>
      )}
    </>
  );
}

export function AutomationForm({
  title,
  submitLabel,
  form,
  fill,
  goneFlow,
  unknownStart = false,
  saving,
  onSave,
  onCancel,
}: AutomationFormProps) {
  const ids = idsOf(useId());
  const { tried, busy, submit, readScript, questions } = useFormSave(form, {
    ids,
    saving,
    onSave,
  });
  const { flow, repo, preview, draft, trigger, change, asksAt } = form;
  const shown =
    tried || form.refused !== null
      ? form.problems
      : shownBeforeTrying(form, fill);
  const ready = form.groups !== null;
  const focusFirst = useEffectEvent(() => {
    focusField(fill === null ? ids.name : ids.inputOf(fill));
  });
  useEffect(() => {
    if (ready) {
      focusFirst();
    }
  }, [ready]);

  if (form.groupsFailed) {
    return (
      <NotLoaded
        code="AUTOMATION.FLOWS_NOT_LOADED"
        onRetry={form.rereadGroups}
      />
    );
  }
  if (!ready) {
    return <LoadingIndicator />;
  }
  const where = whereItRuns(form);
  const asksRepo = flow?.level === "personal";
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Page>
        <div className="pt-7">
          <PageHeader scale="view" title={title} />
        </div>
        <form
          aria-label={title}
          noValidate
          className="mt-7 flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <NameField id={ids.name} form={form} error={shown.name} />
          <StartsField
            by={draft.startsBy}
            unknown={unknownStart}
            onChange={(startsBy) => {
              change({ startsBy });
            }}
          />
          <StartFields
            ids={ids}
            form={form}
            problems={shown}
            onRead={readScript}
          />
          <FlowChoice
            id={ids.flow}
            groups={form.groups ?? []}
            flow={flow}
            gone={flow === null ? goneFlow : null}
            error={shown.flow}
            where={asksRepo ? null : where}
            onChoose={(flowId) => {
              change({ flowId });
            }}
          />
          {asksRepo && (
            <RepositoryChoice
              id={ids.repo}
              repos={form.repos}
              repo={repo}
              error={shown.repo}
              where={where}
              onChoose={(repoId) => {
                change({ repoId });
              }}
            />
          )}
          <InputFields form={form} errors={shown} idOf={ids.inputOf} />
          <AgentField
            agent={draft.agent}
            cap={trigger === null ? null : (trigger.draft.mode ?? FIRST_MODE)}
            flow={form.read}
            onChange={(agent, mode) => {
              change({
                agent,
                ...(mode === undefined
                  ? {}
                  : { trigger: { ...draft.trigger, mode } }),
              });
            }}
          />
          <RunNotes byTool={trigger !== null} asksAt={asksAt} />
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="ghost-muted"
              size="sm"
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={preview !== null && preview.problem !== null}
              aria-busy={busy ? true : undefined}
              aria-disabled={busy ? true : undefined}
            >
              {submitLabel}
            </Button>
          </div>
        </form>
      </Page>
      {questions}
    </div>
  );
}
