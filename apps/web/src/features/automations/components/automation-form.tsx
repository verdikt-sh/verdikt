import type { FlowDetail, Repo } from "@repo/sdk";
import { automationRunTitle } from "@repo/sdk/automation-title";
import { MessageSquare } from "lucide-react";
import { useEffect, useEffectEvent, useId, useState } from "react";

import { Page, PageHeader } from "~/components/app-shell/page";
import { FlowFields } from "~/components/flow-fields/flow-fields";
import { LaunchTextField } from "~/components/flow-fields/launch-text-field";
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
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { ScheduleFields } from "~/features/automations/components/schedule-fields";
import {
  type AutomationForm as Form,
  fieldsOf,
} from "~/features/automations/hooks/use-automation-form";
import { useScriptQuestion } from "~/features/automations/hooks/use-script-question";
import type { FormProblems } from "~/features/automations/lib/form-problems";
import { LAUNCH_TEXT } from "~/features/automations/stores/automation-drafts";
import { useConfirm } from "~/hooks/use-confirm";

export type AutomationFields = NonNullable<ReturnType<typeof fieldsOf>>;

type AutomationFormProps = {
  title: string;
  submitLabel: string;
  form: Form;
  fill: string | null;
  goneFlow: string | null;
  saving: boolean;
  onSave: (fields: AutomationFields, repo: Repo) => void;
  onCancel: () => void;
};

const NO_STEPS: FlowDetail["steps"] = [];

const NO_PROBLEMS: FormProblems = {
  name: null,
  flow: null,
  repo: null,
  inputs: {},
  secrets: null,
};

const CONTROL =
  "input:not([tabindex='-1']), textarea, [role=radio], button:not([tabindex='-1'])";

function focusField(id: string): void {
  const field = document.getElementById(id);
  const control =
    field?.matches("input, textarea, button") === true
      ? field
      : field?.querySelector<HTMLElement>(CONTROL);
  control?.focus();
  control?.closest("[data-slot=field]")?.scrollIntoView?.({ block: "nearest" });
}

function onlyOf(
  problems: FormProblems["inputs"],
  input: string | null,
): FormProblems["inputs"] {
  const problem = input === null ? undefined : problems[input];
  return input === null || problem === undefined ? {} : { [input]: problem };
}

function whereItRuns({ repo, branch }: Form): string | null {
  if (repo === null) {
    return null;
  }
  return branch === null
    ? `Runs in ${repo.name}.`
    : `Runs in ${repo.name}, from ${branch}.`;
}

function NameField({
  id,
  form: { name, preview, change },
  error,
}: {
  id: string;
  form: Form;
  error: string | null;
}) {
  const [next] = preview?.next ?? [];
  return (
    <Field data-invalid={error === null ? undefined : true}>
      <FieldLabel htmlFor={id}>Name</FieldLabel>
      <Input
        id={id}
        value={name}
        autoComplete="off"
        maxLength={1000}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={`${id}-about`}
        onChange={(event) => {
          change({ name: event.target.value });
        }}
      />
      {error === null ? (
        <FieldDescription id={`${id}-about`} scale="note">
          {next !== undefined &&
            `Each run is a task named ${automationRunTitle(name.trim() === "" ? "…" : name, new Date(next))}`}
        </FieldDescription>
      ) : (
        <FieldError id={`${id}-about`}>{error}</FieldError>
      )}
    </Field>
  );
}

function InputFields({
  form: { flow, repo, read, values, skills, called, keptSecrets, changeValue },
  errors,
  idOf,
}: {
  form: Form;
  errors: FormProblems;
  idOf: (input: string) => string;
}) {
  if (flow?.launchAsk === "text") {
    return (
      <LaunchTextField
        key={flow.id}
        steps={read?.steps ?? NO_STEPS}
        id={idOf(LAUNCH_TEXT)}
        value={values[LAUNCH_TEXT] ?? ""}
        error={errors.inputs[LAUNCH_TEXT]}
        called={called}
        onChange={(text) => {
          changeValue(LAUNCH_TEXT, text);
        }}
      />
    );
  }
  if (flow === null || flow.inputs.length === 0) {
    return null;
  }
  return (
    <div className="rounded-lg border p-4">
      <p className="mb-3 text-note-muted">
        Inputs of <span className="font-mono">{flow.token}</span>
      </p>
      <FlowFields
        key={flow.id}
        flow={flow}
        repo={repo}
        values={values}
        errors={errors.inputs}
        skills={skills}
        called={called}
        keptSecrets={keptSecrets}
        idOf={idOf}
        onChange={changeValue}
        onEdited={() => undefined}
      />
      {errors.secrets !== null && (
        <FieldError className="mt-3">{errors.secrets}</FieldError>
      )}
    </div>
  );
}

function StartFields({
  cronId,
  form: { draft, preview, change },
}: {
  cronId: string;
  form: Form;
}) {
  return draft.trigger === null ? (
    <ScheduleFields
      cronId={cronId}
      schedule={draft}
      problem={preview?.problem ?? null}
      next={preview?.next ?? []}
      onChange={change}
    />
  ) : (
    <p className="text-item">
      Starts on what{" "}
      <span className="font-mono">{draft.trigger.tool.name}</span> finds.
    </p>
  );
}

export function AutomationForm({
  title,
  submitLabel,
  form,
  fill,
  goneFlow,
  saving,
  onSave,
  onCancel,
}: AutomationFormProps) {
  const own = useId();
  const [tried, setTried] = useState(false);
  const { asking, approvedFirst, dialog } = useScriptQuestion();
  const { flow, repo, problems, ownProblems, preview, draft, change, asksAt } =
    form;
  const idOf = (input: string): string => `${own}-input-${input}`;
  const ids = {
    name: `${own}-name`,
    flow: `${own}-flow`,
    repo: `${own}-repo`,
    cron: `${own}-cron`,
  };
  const shown =
    tried || form.refused !== null
      ? problems
      : {
          ...NO_PROBLEMS,
          flow: draft.flowId === null ? null : problems.flow,
          inputs: onlyOf(problems.inputs, fill),
        };
  const ready = form.groups !== null;
  const focusFirst = useEffectEvent(() => {
    focusField(fill === null ? ids.name : idOf(fill));
  });
  useEffect(() => {
    if (ready) {
      focusFirst();
    }
  }, [ready]);

  const firstWrong = (): string | null => {
    if (ownProblems.name !== null) {
      return ids.name;
    }
    if (ownProblems.flow !== null) {
      return ids.flow;
    }
    if (ownProblems.repo !== null) {
      return ids.repo;
    }
    const names = [
      ...(flow?.inputs.map(({ name }) => name) ?? []),
      LAUNCH_TEXT,
    ];
    const input = names.find((name) => name in ownProblems.inputs);
    if (input !== undefined) {
      return idOf(input);
    }
    return preview !== null && preview.problem !== null ? ids.cron : null;
  };

  const submit = (): void => {
    if (saving || asking) {
      return;
    }
    setTried(true);
    const wrong = firstWrong();
    if (wrong !== null) {
      focusField(wrong);
      return;
    }
    const fields = fieldsOf(form);
    if (fields !== null && flow !== null && repo !== null) {
      const { launchText, inputs, agent = null } = fields;
      approvedFirst({ flow, repo, launchText, inputs, agent }, () => {
        onSave(fields, repo);
      });
    }
  };
  useConfirm(submit, true);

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
  const busy = saving || asking;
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
          <InputFields form={form} errors={shown} idOf={idOf} />
          <AgentField
            agent={draft.agent}
            flow={form.read}
            onChange={(agent) => {
              change({ agent });
            }}
          />
          <StartFields cronId={ids.cron} form={form} />
          {asksAt !== null && (
            <p className="flex items-center gap-2 text-note-muted">
              <MessageSquare
                aria-hidden="true"
                className="size-3.5 shrink-0 text-warning"
              />
              <span>
                This flow asks you a question at step {asksAt}. Each run will
                wait for you there.
              </span>
            </p>
          )}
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
      {dialog}
    </div>
  );
}
