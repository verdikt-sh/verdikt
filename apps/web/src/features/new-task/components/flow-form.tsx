import type { FlowDetail, FlowSummary, LaunchFrom } from "@repo/sdk";
import { Link, useSearch } from "@tanstack/react-router";
import { FolderGit2 } from "lucide-react";
import {
  type RefObject,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { useFlow } from "~/api/flow.queries";
import { ErrorLine } from "~/components/error-line";
import { RunsWhere } from "~/components/runs-where";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { FlowNotLoaded } from "~/features/new-task/components/flow-asks";
import {
  EarlyField,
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
  type FlowFill,
  initialValuesOf,
  landedOf,
  landingOf,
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
import { messageOf } from "~/lib/messages";
import type { NewTask } from "~/lib/task-cache";

const FIRST_CONTROL =
  "input:not([tabindex='-1']), textarea, [role=radio], button:not([tabindex='-1'])";

type FlowFormProps = {
  id: string;
  summary: FlowSummary | null;
  read: ReturnType<typeof useFlow>;
  from: LaunchFrom;
  back: BackToList;
  shown: ShownView;
  starting: boolean;
  onLaunch: (start: NewTask) => void;
};

function repoProblemOf(
  flow: Pick<FlowSummary, "id" | "token">,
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

function textErrorOf(
  flow: Pick<FlowSummary, "token">,
  text: string,
): string | null {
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

function putCaretAtEnd(field: HTMLElement | null | undefined): void {
  if (
    (field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement) &&
    field.selectionEnd !== null
  ) {
    field.setSelectionRange(field.value.length, field.value.length);
  }
}

function focusField(id: string): void {
  const field = document.getElementById(id);
  (field?.matches("input, textarea, button") === true
    ? field
    : firstControlIn(field)
  )?.focus();
  putCaretAtEnd(field);
  requestAnimationFrame(() => {
    field?.closest("[data-slot=field]")?.scrollIntoView({ block: "nearest" });
  });
}

function isUnreadable(id: string): boolean {
  const field = document.getElementById(id);
  return field instanceof HTMLInputElement && field.validity.badInput;
}

function useFirstFocus(
  read: boolean,
  {
    fields,
    launch,
    landing,
  }: {
    fields: RefObject<HTMLDivElement | null>;
    launch: RefObject<HTMLButtonElement | null>;
    landing: string | null;
  },
): void {
  const shown = useRef(false);
  const focus = useEffectEvent(() => {
    const landed = landing === null ? null : document.getElementById(landing);
    const first = landed ?? firstControlIn(fields.current) ?? launch.current;
    first?.focus();
    putCaretAtEnd(first);
  });
  useLayoutEffect(() => {
    if (!shown.current || (read && document.activeElement === document.body)) {
      focus();
    }
    shown.current = true;
  }, [read]);
}

function problemOf({
  flow,
  known,
  from,
  chosen,
}: {
  flow: FlowDetail | null;
  known: FlowDetail | FlowSummary | null;
  from: LaunchFrom;
  chosen: ReturnType<typeof useTaskRepo>;
}): string | null {
  if (known === null) {
    return null;
  }
  const own = flow === null ? known.problem : launchProblemOf(flow, from);
  return own ?? repoProblemOf(known, chosen);
}

function launchLabelOf(
  known: FlowDetail | FlowSummary | null,
  from: LaunchFrom,
): string {
  return from === "local" && known !== null && hasLocalCopy(known)
    ? `Launch from ${localSourceOf(known.local)}`
    : "Launch";
}

function FormBody({
  form: { flow, known, chosen, kept, tried, unfinished },
  ids: { idOf, textId },
  onEdited,
  onChange,
}: {
  form: {
    flow: FlowDetail | null;
    known: FlowDetail | FlowSummary | null;
    chosen: ReturnType<typeof useTaskRepo>;
    kept: FlowFill;
    tried: boolean;
    unfinished: readonly string[];
  };
  ids: { idOf: (input: string) => string; textId: string };
  onEdited: () => void;
  onChange: (fill: FlowFill) => void;
}) {
  if (known?.launchAsk === "nothing") {
    return <NothingToFill token={known.token} />;
  }
  if (known?.launchAsk === "text") {
    const error = tried ? textErrorOf(known, kept.text) : null;
    return (
      <LaunchTextField
        steps={flow?.steps ?? []}
        id={textId}
        value={kept.text}
        error={error ?? undefined}
        onChange={(text) => {
          onChange({ ...kept, text });
        }}
      />
    );
  }
  if (flow === null) {
    return (
      <EarlyField
        value={kept.early}
        onChange={(early) => {
          onChange({ ...kept, early });
        }}
      />
    );
  }
  const values = { ...initialValuesOf(flow), ...kept.values };
  const refused = refusedOf(flow.inputs, values);
  const unread = Object.fromEntries(
    unfinished.map((name) => [name, messageOf("FLOW_FORM.UNREADABLE").text]),
  );
  return (
    <FlowFields
      flow={flow}
      repoId={chosen.repo?.id ?? null}
      values={values}
      errors={
        tried ? { ...unmetOf(flow, values), ...refused, ...unread } : refused
      }
      idOf={idOf}
      onEdited={onEdited}
      onChange={(input, value) => {
        onEdited();
        onChange({ ...kept, values: { ...kept.values, [input]: value } });
      }}
    />
  );
}

function StepsPane({
  known,
  flow,
  shown,
}: {
  known: FlowDetail | FlowSummary;
  flow: FlowDetail | null;
  shown: ShownView;
}) {
  return (
    <LaunchPane
      label="Steps of the flow"
      header={<FlowPaneHeader flow={known} shown={shown} />}
      footer={
        <>
          <RunsWhere onCheckout={known.onCheckout} />
          <Button variant="ghost-muted" size="sm" asChild>
            <Link to="/flows/$flowId" params={{ flowId: known.id }}>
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
      {flow !== null && <FlowSteps flow={flow} view={shown.view} />}
    </LaunchPane>
  );
}

export function FlowForm({
  id,
  summary,
  read: { flow, loading: reading, failed },
  from: chosenFrom,
  back,
  shown,
  starting,
  onLaunch,
}: FlowFormProps) {
  const known = flow ?? summary;
  const from = known === null ? chosenFrom : launchFromOf(known, chosenFrom);
  const note = flow === null ? null : localNoteOf(flow, from);
  const { chosen, offered, loading, startOf } = useFlowStart(id);
  const { repo } = useSearch({ from: "/_app/new-task" });
  const stored = useFlowFill(id);
  const { change } = useFlowFillActions();
  const kept = flow === null ? stored : landedOf(flow, stored);
  const [tried, setTried] = useState(false);
  const [unfinished, setUnfinished] = useState<readonly string[]>([]);
  const formId = useId();
  const idOf = (input: string): string => `${formId}-${input}`;
  const textId = `${formId}:text`;
  const fields = useRef<HTMLDivElement>(null);
  const launchButton = useRef<HTMLButtonElement>(null);
  const landing = flow === null ? null : landingOf(flow, stored);
  useFirstFocus(flow !== null, {
    fields,
    launch: launchButton,
    landing: landing === null ? null : idOf(landing),
  });

  const problem = problemOf({ flow, known, from, chosen });

  const unreadNames = (): string[] =>
    (flow?.inputs ?? [])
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

  const launch = (given: FlowFill): void => {
    if (flow === null) {
      return;
    }
    const { text, values: typed } = landedOf(flow, given);
    const values = { ...initialValuesOf(flow), ...typed };
    const unmet = {
      ...refusedOf(flow.inputs, values),
      ...unmetOf(flow, values),
    };
    setTried(true);
    const unread = unreadNames();
    setUnfinished(unread);
    const wrong =
      unread[0] ?? flow.inputs.find(({ name }) => name in unmet)?.name;
    if (wrong !== undefined) {
      focusField(idOf(wrong));
      return;
    }
    if (flow.launchAsk === "text" && textErrorOf(flow, text) !== null) {
      focusField(textId);
      return;
    }
    const start =
      problem === null && !starting
        ? startOf(flow, { from, fill: { text, values, early: "" } })
        : null;
    if (start !== null) {
      onLaunch(start);
    }
  };
  const press = useHeldPress<FlowFill>(
    { on: repo, loading: reading || loading || chosen.flows.loading },
    launch,
  );
  const attempt = (): void => {
    press(stored);
  };
  useConfirm(attempt, true);

  return (
    <>
      <form
        aria-label={known === null ? "Your inputs" : `Inputs of ${known.token}`}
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
                disabled={problem !== null || (flow === null && !reading)}
                aria-disabled={starting ? true : undefined}
              >
                {launchLabelOf(known, from)}
                <ShortcutHint
                  id="confirm"
                  tone="on-primary"
                  className="ml-0.5 hidden @2xl/launch:inline-flex"
                />
              </Button>
            </>
          }
        >
          {flow === null && !reading ? (
            <FlowNotLoaded failed={failed} />
          ) : (
            <div
              ref={fields}
              className="flex min-h-full flex-col gap-4 p-4 pt-2"
            >
              {problem !== null && (
                <ErrorLine id="flow-launch-problem" text={problem} />
              )}
              {!offered && <ModelNotOffered />}
              {note !== null && (
                <p role="status" className="text-note-muted">
                  {note}
                </p>
              )}
              <FormBody
                form={{ flow, known, chosen, kept, tried, unfinished }}
                ids={{ idOf, textId }}
                onEdited={forgetFinished}
                onChange={(fill) => {
                  change(id, fill);
                }}
              />
            </div>
          )}
        </LaunchPane>
      </form>
      {known !== null && <StepsPane known={known} flow={flow} shown={shown} />}
    </>
  );
}
