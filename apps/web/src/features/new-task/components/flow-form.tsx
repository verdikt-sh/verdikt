import type { FlowDetail, LaunchFrom } from "@repo/sdk";
import { Link, useSearch } from "@tanstack/react-router";
import { FolderGit2 } from "lucide-react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";

import { ErrorLine } from "~/components/error-line";
import { RunsWhere } from "~/components/runs-where";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  FlowFields,
  LaunchTextField,
  NothingToFill,
} from "~/features/new-task/components/flow-fields";
import {
  FlowPaneHeader,
  type ShownView,
} from "~/features/new-task/components/flow-pane-header";
import { FlowSteps } from "~/features/new-task/components/flow-steps";
import {
  type BackToList,
  FillHeader,
} from "~/features/new-task/components/launch-breadcrumb";
import { LaunchPane } from "~/features/new-task/components/launch-frame";
import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { RepositoryMenu } from "~/features/new-task/components/repository-menu";
import { useAddRepository } from "~/features/new-task/hooks/use-add-repository";
import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { useFlowStart } from "~/features/new-task/hooks/use-flow-start";
import { useHeldPress } from "~/features/new-task/hooks/use-held-press";
import type { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { isTooLong, PROMPT_LIMIT } from "~/features/new-task/lib/composer";
import {
  initialValuesOf,
  unmetOf,
  refusedOf,
} from "~/features/new-task/lib/flow-form";
import {
  useFlowFill,
  useFlowFillActions,
} from "~/features/new-task/stores/flow-fills";
import { useConfirm } from "~/hooks/use-confirm";
import {
  hasLocalCopy,
  launchFromOf,
  launchProblemOf,
  localNoteOf,
  localSourceOf,
} from "~/lib/flow-launch-from";
import { launchAskOf } from "~/lib/launch-ask";
import { messageOf } from "~/lib/messages";
import type { NewTask } from "~/lib/task-cache";

const FIRST_CONTROL =
  "input:not([tabindex='-1']), textarea, [role=radio], button:not([tabindex='-1'])";

type FlowFormProps = {
  flow: FlowDetail;
  from: LaunchFrom;
  back: BackToList;
  shown: ShownView;
  starting: boolean;
  onLaunch: (start: NewTask) => void;
};

function repoProblemOf(
  flow: FlowDetail,
  { flows, home, repo }: ReturnType<typeof useTaskRepo>,
): string | null {
  if (home !== null) {
    return flows.flows.some(
      ({ level, token }) => level === "personal" && token === flow.token,
    )
      ? messageOf("FLOW_FORM.REPLACED", { flow: flow.token }).text
      : null;
  }
  const offered =
    flows.failed ||
    flows.loading ||
    flows.flows.some(({ id }) => id === flow.id);
  return offered || repo === null
    ? null
    : messageOf("FLOW_FORM.OTHER_REPO", { flow: flow.token, repo: repo.name })
        .text;
}

function RepositoryOf({
  chosen: { home, repos, lastRepo, repo },
}: {
  chosen: ReturnType<typeof useTaskRepo>;
}) {
  const choose = useChooseRepo();
  const addRepository = useAddRepository(choose);
  if (home !== null) {
    return (
      <p className="flex min-w-0 items-center gap-1.5 text-note-muted">
        <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="truncate">{home.name}</span>
      </p>
    );
  }
  return (
    <div className="-ml-2 min-w-0">
      <RepositoryMenu
        repos={repos}
        lastRepo={lastRepo}
        chosen={repo?.id ?? null}
        onChoose={choose}
        onAdd={addRepository}
      />
    </div>
  );
}

function textErrorOf(flow: FlowDetail, text: string): string | null {
  if (text.trim() === "") {
    return messageOf("FLOW_FORM.TEXT_MISSING", { flow: flow.token }).text;
  }
  return isTooLong(`${flow.token} ${text}`)
    ? messageOf("FLOW_FORM.TOO_LONG", { limit: PROMPT_LIMIT }).text
    : null;
}

function firstControlIn(
  area: HTMLElement | null,
): HTMLElement | null | undefined {
  const first = area?.querySelector<HTMLElement>(FIRST_CONTROL);
  return (
    first
      ?.closest("[role=radiogroup]")
      ?.querySelector<HTMLElement>("[role=radio][aria-checked=true]") ?? first
  );
}

function focusField(id: string): void {
  const field = document.getElementById(id);
  (field?.matches("input, textarea, button") === true
    ? field
    : firstControlIn(field)
  )?.focus();
  requestAnimationFrame(() => {
    field?.closest("[data-slot=field]")?.scrollIntoView({ block: "nearest" });
  });
}

function isUnreadable(id: string): boolean {
  const field = document.getElementById(id);
  return field instanceof HTMLInputElement && field.validity.badInput;
}

function useFirstFocus({
  fields,
  launch,
}: {
  fields: RefObject<HTMLDivElement | null>;
  launch: RefObject<HTMLButtonElement | null>;
}): void {
  useEffect(() => {
    (firstControlIn(fields.current) ?? launch.current)?.focus();
  }, [fields, launch]);
}

export function FlowForm({
  flow,
  from: chosenFrom,
  back,
  shown,
  starting,
  onLaunch,
}: FlowFormProps) {
  const from = launchFromOf(flow, chosenFrom);
  const note = localNoteOf(flow, from);
  const { chosen, offered, loading, startOf } = useFlowStart(flow.id);
  const { repo } = useSearch({ from: "/_app/new-task" });
  const kept = useFlowFill(flow.id);
  const { change } = useFlowFillActions();
  const fill = {
    text: kept.text,
    values: { ...initialValuesOf(flow), ...kept.values },
  };
  const [tried, setTried] = useState(false);
  const [unfinished, setUnfinished] = useState<readonly string[]>([]);
  const formId = useId();
  const idOf = (input: string): string => `${formId}-${input}`;
  const textId = `${formId}:text`;
  const fields = useRef<HTMLDivElement>(null);
  const launchButton = useRef<HTMLButtonElement>(null);
  useFirstFocus({ fields, launch: launchButton });

  const ask = launchAskOf(flow);
  const unfinishedErrors = Object.fromEntries(
    unfinished.map((name) => [name, messageOf("FLOW_FORM.UNREADABLE").text]),
  );
  const refused = refusedOf(flow.inputs, fill.values);
  const unmet = unmetOf(flow, fill.values);
  const textError = ask === "text" ? textErrorOf(flow, fill.text) : null;
  const wrong = flow.inputs.find(
    ({ name }) => name in refused || name in unmet,
  );
  const problem = launchProblemOf(flow, from) ?? repoProblemOf(flow, chosen);

  const unreadNames = (): string[] =>
    flow.inputs
      .map(({ name }) => name)
      .filter((name) => isUnreadable(idOf(name)));

  const forgetFinished = (): void => {
    const unread = unreadNames();
    setUnfinished((current) =>
      current.length === 0
        ? current
        : current.filter((name) => unread.includes(name)),
    );
  };

  const launch = (): void => {
    setTried(true);
    const unread = unreadNames();
    setUnfinished(unread);
    const [firstUnread] = unread;
    if (firstUnread !== undefined) {
      focusField(idOf(firstUnread));
      return;
    }
    if (wrong !== undefined) {
      focusField(idOf(wrong.name));
      return;
    }
    if (textError !== null) {
      focusField(textId);
      return;
    }
    const start =
      problem === null && !starting ? startOf(flow, { from, fill }) : null;
    if (start !== null) {
      onLaunch(start);
    }
  };
  const attempt = useHeldPress(
    {
      on: JSON.stringify([repo, kept]),
      loading: loading || chosen.flows.loading,
    },
    launch,
  );
  useConfirm(attempt, true);

  return (
    <>
      <form
        aria-label={`Inputs of ${flow.token}`}
        className="grid min-h-0 min-w-0"
        onSubmit={(event) => {
          event.preventDefault();
          attempt();
        }}
      >
        <LaunchPane
          label="Your inputs"
          header={<FillHeader title="Your inputs" back={back} />}
          footer={
            <>
              <RepositoryOf chosen={chosen} />
              <Button
                ref={launchButton}
                type="submit"
                size="sm"
                disabled={problem !== null}
                aria-disabled={starting ? true : undefined}
              >
                {from === "local" && hasLocalCopy(flow)
                  ? `Launch from ${localSourceOf(flow.local)}`
                  : "Launch"}
                <ShortcutHint
                  id="confirm"
                  tone="on-primary"
                  className="ml-0.5 hidden @2xl/launch:inline-flex"
                />
              </Button>
            </>
          }
        >
          <div ref={fields} className="flex min-h-full flex-col gap-4 p-4 pt-2">
            {problem !== null && (
              <ErrorLine id="flow-launch-problem" text={problem} />
            )}
            {!offered && <ModelNotOffered />}
            {note !== null && (
              <p role="status" className="text-note-muted">
                {note}
              </p>
            )}
            {ask === "inputs" && (
              <FlowFields
                flow={flow}
                repoId={chosen.repo?.id ?? null}
                values={fill.values}
                errors={
                  tried
                    ? { ...unmet, ...refused, ...unfinishedErrors }
                    : refused
                }
                idOf={idOf}
                onEdited={forgetFinished}
                onChange={(input, value) => {
                  forgetFinished();
                  change(flow.id, {
                    ...kept,
                    values: { ...kept.values, [input]: value },
                  });
                }}
              />
            )}
            {ask === "text" && (
              <LaunchTextField
                flow={flow}
                id={textId}
                value={fill.text}
                error={tried ? (textError ?? undefined) : undefined}
                onChange={(text) => {
                  change(flow.id, { ...kept, text });
                }}
              />
            )}
            {ask === "nothing" && <NothingToFill token={flow.token} />}
          </div>
        </LaunchPane>
      </form>
      <LaunchPane
        label="Steps of the flow"
        header={<FlowPaneHeader flow={flow} shown={shown} />}
        footer={
          <>
            <RunsWhere onCheckout={flow.onCheckout} />
            <Button variant="ghost-muted" size="sm" asChild>
              <Link to="/flows/$flowId" params={{ flowId: flow.id }}>
                <span>
                  Open
                  <span className="sr-only @2xl/launch:not-sr-only">
                    {" "}
                    the flow
                  </span>
                </span>
              </Link>
            </Button>
          </>
        }
      >
        <FlowSteps flow={flow} view={shown.view} />
      </LaunchPane>
    </>
  );
}
