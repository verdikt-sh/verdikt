import type { FlowDetail, FlowInput, LaunchFrom } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Info } from "lucide-react";
import { useId, useState } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { useTrustSuggest } from "~/api/flow.mutations";
import { useFlow } from "~/api/flow.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { PageHeader } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { FieldGroup } from "~/components/ui/field";
import { FlowInputRow } from "~/features/new-task/components/flow-input-row";
import { FlowNotLoaded } from "~/features/new-task/components/flow-preview";
import { FlowStepsCard } from "~/features/new-task/components/flow-steps-card";
import { NewTaskNote } from "~/features/new-task/components/new-task-note";
import { RepositoryMenu } from "~/features/new-task/components/repository-menu";
import { SuggestNote } from "~/features/new-task/components/suggest-note";
import { useAddRepository } from "~/features/new-task/hooks/use-add-repository";
import { useInputSuggestions } from "~/features/new-task/hooks/use-input-suggestions";
import { typedIn } from "~/features/new-task/lib/composer";
import {
  filledOf,
  type FormValues,
  initialValuesOf,
  missingOf,
  refusedOf,
} from "~/features/new-task/lib/flow-form";
import { useChosenRepo } from "~/hooks/use-chosen-repo";
import { useClose } from "~/hooks/use-close";
import { useConfirm } from "~/hooks/use-confirm";
import { startChoiceOf } from "~/lib/choices";
import {
  hasLocalCopy,
  launchFromOf,
  launchProblemOf,
  localNoteOf,
  localSourceOf,
} from "~/lib/flow-launch-from";
import { stepCountOf } from "~/lib/flow-node";
import { messageOf } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";
import type { NewTask } from "~/lib/task-cache";

type FlowFormProps = {
  id: string;
  from: LaunchFrom;
  starting: boolean;
  onLaunch: (start: NewTask) => void;
  onClose: () => void;
};

type LoadedFormProps = Omit<FlowFormProps, "id"> & { flow: FlowDetail };

function SuggestedInputRow({
  id,
  repoId,
  flow,
  input,
  value,
  error,
  onChange,
}: {
  id: string;
  repoId: string | null;
  flow: FlowDetail;
  input: FlowInput;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const { answer, ask } = useInputSuggestions({
    repoId,
    flow: flow.name,
    input: input.name,
    query: value,
    suggests: input.suggests,
  });
  const trust = useTrustSuggest();
  return (
    <FlowInputRow
      id={id}
      input={input}
      value={value}
      onChange={onChange}
      error={error}
      suggestions={answer?.kind === "suggestions" ? answer.suggestions : []}
      onAsk={ask}
      note={
        repoId === null ? null : (
          <SuggestNote
            answer={answer}
            onTrust={(fingerprint) => {
              trust.mutate({
                repoId,
                flow: flow.name,
                input: input.name,
                fingerprint,
              });
            }}
          />
        )
      }
    />
  );
}

function offeredIn(
  flow: FlowDetail,
  { flows }: ReturnType<typeof useChosenRepo>,
): boolean {
  return flows.failed || flows.flows.some((one) => one.id === flow.id);
}

function RepositoryLine({ flow }: { flow: FlowDetail }) {
  const chosen = useChosenRepo();
  const { repos, lastRepo, repo } = chosen;
  const addRepository = useAddRepository();
  const choose = useSavePreference(notifySaveRefused);
  const offered = offeredIn(flow, chosen);
  if (flow.level === "project" && offered) {
    return (
      <p className="text-note-muted">
        <span className="font-medium text-foreground">{repo?.name}</span> · The
        flow lives in this repository, so it runs there.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <RepositoryMenu
        repos={repos}
        lastRepo={lastRepo}
        chosen={repo?.id ?? null}
        onChoose={(value) => {
          choose({ name: "lastRepo", value });
        }}
        onAdd={addRepository}
      />
      {!offered && !chosen.flows.loading && repo !== null && (
        <ErrorLine
          id="flow-repo-error"
          text={
            messageOf("FLOW_FORM.OTHER_REPO", {
              flow: flow.token,
              repo: repo.name,
            }).text
          }
        />
      )}
    </div>
  );
}

function focusField(id: string): void {
  const field = document.getElementById(id);
  const target =
    field?.querySelector<HTMLElement>("input, textarea, button") ?? field;
  target?.focus();
}

function LoadedForm({
  flow,
  from: chosenFrom,
  starting,
  onLaunch,
  onClose,
}: LoadedFormProps) {
  const from = launchFromOf(flow, chosenFrom);
  const note = localNoteOf(flow, from);
  const chosen = useChosenRepo();
  const { repo, preferences } = chosen;
  const models = useClaudeModels();
  const [values, setValues] = useState<FormValues>(() => initialValuesOf(flow));
  const [tried, setTried] = useState(false);
  const formId = useId();
  const fieldIdOf = (input: string): string => `${formId}-${input}`;
  const refused = refusedOf(flow.inputs, values);
  const missing = missingOf(flow, values);
  const problem = launchProblemOf(flow, from);
  const incomplete =
    flow.inputs.find(({ name }) => name in refused || name in missing)?.name ??
    null;
  const choice = startChoiceOf(preferences.data, models.data);
  const ready =
    problem === null &&
    repo !== null &&
    offeredIn(flow, chosen) &&
    choice?.offered === true;

  const attempt = (): void => {
    setTried(true);
    if (incomplete !== null) {
      focusField(fieldIdOf(incomplete));
      return;
    }
    if (!ready || starting) {
      return;
    }
    onLaunch({
      id: createUuidV7(),
      prompt: flow.token,
      inputs: filledOf(flow.inputs, values),
      from,
      repoId: repo.id,
      repoName: repo.name,
      orgId: preferences.data?.currentOrganisation ?? null,
      session: {
        id: createUuidV7(),
        model: choice.model,
        effort: choice.effort,
        permissionMode: choice.permissionMode,
        fastMode: choice.fastMode,
      },
    });
  };

  useConfirm(attempt, ready);
  useClose((event) => {
    if (!typedIn(event)) {
      onClose();
    }
  });

  return (
    <form
      aria-label={`Inputs of ${flow.token}`}
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        attempt();
      }}
    >
      <div className="flex flex-col gap-2">
        <Button variant="ghost-muted" size="sm" className="self-start" asChild>
          <Link to="/new-task" search={{ pick: flow.id }}>
            <ArrowLeft aria-hidden="true" />
            All flows
          </Link>
        </Button>
        <PageHeader
          scale="view"
          title={flow.token}
          description={
            <>
              {stepCountOf(flow.steps.length)} ·{" "}
              <Link
                to="/new-task"
                search={{ pick: flow.id }}
                className="underline-offset-4 hover:underline"
              >
                see the graph
              </Link>
            </>
          }
        />
        {flow.description !== null && (
          <p className="text-body">{flow.description}</p>
        )}
        {note !== null && (
          <p role="status" className="text-note-muted">
            {note}
          </p>
        )}
      </div>
      <FlowStepsCard steps={flow.steps} values={values} />
      {flow.inputs.length === 0 ? (
        <p className="text-note-muted">This flow asks for nothing.</p>
      ) : (
        <FieldGroup>
          {flow.inputs.map((input) => (
            <SuggestedInputRow
              key={input.name}
              id={fieldIdOf(input.name)}
              repoId={repo?.id ?? null}
              flow={flow}
              input={input}
              value={values[input.name] ?? ""}
              error={
                refused[input.name] ?? (tried ? missing[input.name] : undefined)
              }
              onChange={(value) => {
                setValues((current) => ({ ...current, [input.name]: value }));
              }}
            />
          ))}
        </FieldGroup>
      )}
      <RepositoryLine flow={flow} />
      {problem !== null && (
        <ErrorLine id="flow-launch-problem" text={problem} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <p className="flex items-center gap-1.5 text-note-muted">
          <Info aria-hidden="true" className="size-3.5 shrink-0" />
          <span>
            Each step sets its agent, model, effort and permissions. See{" "}
            <Link
              to="/flows/$flowId"
              params={{ flowId: flow.id }}
              className="font-mono underline-offset-4 hover:underline"
            >
              {flow.token}
            </Link>
          </span>
        </p>
        <Button
          type="submit"
          size="sm"
          disabled={!ready || incomplete !== null}
          aria-disabled={starting ? true : undefined}
        >
          {from === "local" && hasLocalCopy(flow)
            ? `Launch from ${localSourceOf(flow.local)}`
            : "Launch"}
          <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
        </Button>
      </div>
      <NewTaskNote
        notOffered={choice?.offered === false}
        tooLong={false}
        firstName={null}
        localDraftName={null}
      />
    </form>
  );
}

export function FlowForm({
  id,
  from,
  starting,
  onLaunch,
  onClose,
}: FlowFormProps) {
  const { flow, loading, failed } = useFlow(id);
  if (flow === null) {
    return loading ? null : <FlowNotLoaded failed={failed} />;
  }
  return (
    <LoadedForm
      key={flow.id}
      flow={flow}
      from={from}
      starting={starting}
      onLaunch={onLaunch}
      onClose={onClose}
    />
  );
}
